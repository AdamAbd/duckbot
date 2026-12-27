import { botAgentName, type GroupView, type MemberBot } from "@duckbot/domain";
import { migrateDurableObject } from "@duckbot/db";
import * as schema from "@duckbot/db/group";
import { Agent, getAgentByName, type Connection } from "agents";
import { drizzle } from "drizzle-orm/durable-sqlite";
import type { BotAgent } from "../bot/bot-agent";
import type { HarnessEnv } from "../env";
import { rpc } from "../hub/errors";
import { errorFields, logEvent } from "../observability/log";
import { encodeSyncEvent, SYNC_EVENTS } from "../surfaces/ws-hub";
import type { StartSurfaceRunInput, SurfaceRunEvent } from "../team/surface";
import { GroupEngine, type GroupConfig } from "./group-engine";

/**
 * One Durable Object per Group (`/groups/<id>`), name `userId:groupId` built by the Worker from the
 * authenticated session and the D1 Group row (never from URL parameters alone). Hibernatable
 * WebSocket with the same sync frame family as `BotAgent`: the Group broadcasts
 * `duckbot.group-updated` and Surfaces refetch the state over HTTP.
 */
export class GroupDO extends Agent<HarnessEnv> {
  private engineInstance: GroupEngine | null = null;

  override onStart(): void {
    migrateDurableObject(this.ctx.storage, schema.migrations);
  }

  override shouldSendProtocolMessages(): boolean {
    return false;
  }

  private get ids(): { userId: string; groupId: string } {
    const i = this.name.indexOf(":");
    if (i <= 0) throw new Error("GroupDO name must be userId:groupId");
    return { userId: this.name.slice(0, i), groupId: this.name.slice(i + 1) };
  }

  private engine(): GroupEngine {
    if (!this.engineInstance) {
      migrateDurableObject(this.ctx.storage, schema.migrations);
      const db = drizzle(this.ctx.storage, { schema });
      this.engineInstance = new GroupEngine(db, {
        startRun: (botId, input) => this.startRun(botId, input),
        route: (text, members) => this.route(text, members),
        changed: () => this.broadcast(encodeSyncEvent(SYNC_EVENTS.groupUpdated, { groupId: this.ids.groupId })),
        now: () => Date.now(),
      });
    }
    return this.engineInstance;
  }

  private bot(botId: string): Promise<DurableObjectStub<BotAgent>> {
    return getAgentByName(
      this.env.BotAgent as unknown as DurableObjectNamespace<BotAgent>,
      botAgentName(this.ids.userId, botId),
    );
  }

  private async startRun(botId: string, input: StartSurfaceRunInput) {
    return (await this.bot(botId)).startSurfaceRun(input);
  }

  private async route(text: string, members: ReadonlyArray<MemberBot>): Promise<string[] | null> {
    const lead = this.engine().config()?.group.leadBotId ?? members[0]?.id;
    if (!lead) return null;
    return (await this.bot(lead)).routeGroup(text, [...members]);
  }

  override onConnect(connection: Connection): void {
    connection.send(encodeSyncEvent(SYNC_EVENTS.hello, { groupId: this.ids.groupId }));
  }

  /** Long work (Bot replies) continues after the RPC returns. */
  private background(work: () => Promise<void>): void {
    void this.keepAliveWhile(work).catch((error: unknown) =>
      logEvent("warn", "group.background_failed", { groupId: this.ids.groupId, ...errorFields(error) }),
    );
  }

  // ------------------------------------------------------------------ RPC

  async configure(group: GroupView, userFirstName: string, introduce: boolean): Promise<void> {
    return rpc(() => this.engine().configure({ group, userFirstName } satisfies GroupConfig, { introduce }));
  }

  async removeMember(botId: string, nextLeadBotId: string | null): Promise<void> {
    return rpc(() => this.engine().removeMember(botId, nextLeadBotId));
  }

  async getState() {
    return rpc(() => this.engine().state());
  }

  async postMessage(text: string) {
    return rpc(async () => {
      const engine = this.engine();
      const config = engine.config();
      if (!config) throw new Error("[not_found] Group not found");
      if (config.group.archived) throw new Error("[conflict] This Group is archived");
      this.background(() => engine.userMessage(text));
      return { ok: true as const };
    });
  }

  async continueRounds(rounds: number) {
    return rpc(async () => {
      this.background(() => this.engine().continueRounds(rounds));
      return { ok: true as const };
    });
  }

  async requestSummary() {
    return rpc(async () => {
      this.background(() => this.engine().requestSummary());
      return { ok: true as const };
    });
  }

  /** From a member `BotAgent` (Surface Run progress). */
  async surfaceEvent(event: SurfaceRunEvent): Promise<void> {
    await this.engine().botEvent(event);
  }

  /** Delete: drop every message (the Worker deletes the D1 rows). */
  async destroyGroup(): Promise<void> {
    await this.ctx.storage.deleteAll();
    this.engineInstance = null;
  }
}
