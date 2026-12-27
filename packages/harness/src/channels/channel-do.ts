import {
  botAgentName,
  userHubName,
  type ChannelAttachment,
  type ChannelView,
  type ThreadLabels,
} from "@duckbot/domain";
import { migrateDurableObject } from "@duckbot/db";
import * as schema from "@duckbot/db/channel";
import { Agent, getAgentByName, type Connection } from "agents";
import { drizzle } from "drizzle-orm/durable-sqlite";
import type { BotAgent } from "../bot/bot-agent";
import type { HarnessEnv } from "../env";
import { rpc } from "../hub/errors";
import type { UserHub } from "../hub/user-hub";
import { errorFields, logEvent } from "../observability/log";
import { encodeSyncEvent, SYNC_EVENTS } from "../surfaces/ws-hub";
import type { SurfaceRunEvent } from "../team/surface";
import { ChannelEngine, type ReplyInput } from "./channel-engine";

/**
 * One Durable Object per Channel (`/channels/<id>`), name `userId:channelId` built by the Worker
 * from the authenticated session and the D1 Channel row. Hibernatable WebSocket: broadcasts
 * `duckbot.channel-updated { threadId }`; Surfaces refetch the Channel view or the Thread.
 */
export class ChannelDO extends Agent<HarnessEnv> {
  private engineInstance: ChannelEngine | null = null;

  override onStart(): void {
    migrateDurableObject(this.ctx.storage, schema.migrations);
  }

  override shouldSendProtocolMessages(): boolean {
    return false;
  }

  private get ids(): { userId: string; channelId: string } {
    const i = this.name.indexOf(":");
    if (i <= 0) throw new Error("ChannelDO name must be userId:channelId");
    return { userId: this.name.slice(0, i), channelId: this.name.slice(i + 1) };
  }

  private engine(): ChannelEngine {
    if (!this.engineInstance) {
      migrateDurableObject(this.ctx.storage, schema.migrations);
      const db = drizzle(this.ctx.storage, { schema });
      this.engineInstance = new ChannelEngine(db, {
        startRun: async (botId, input) =>
          (
            await getAgentByName(
              this.env.BotAgent as unknown as DurableObjectNamespace<BotAgent>,
              botAgentName(this.ids.userId, botId),
            )
          ).startSurfaceRun(input),
        putDesk: async (item) => {
          const hub = await getAgentByName(
            this.env.UserHub as unknown as DurableObjectNamespace<UserHub>,
            userHubName(this.ids.userId),
          );
          await hub.putDeskItem(item);
        },
        changed: (threadId) =>
          this.broadcast(encodeSyncEvent(SYNC_EVENTS.channelUpdated, { channelId: this.ids.channelId, threadId })),
        now: () => Date.now(),
      });
    }
    return this.engineInstance;
  }

  override onConnect(connection: Connection): void {
    connection.send(encodeSyncEvent(SYNC_EVENTS.hello, { channelId: this.ids.channelId }));
  }

  private background(work: () => Promise<unknown>): void {
    void this.keepAliveWhile(async () => {
      await work();
    }).catch((error: unknown) =>
      logEvent("warn", "channel.background_failed", { channelId: this.ids.channelId, ...errorFields(error) }),
    );
  }

  private ready(): ChannelEngine {
    const engine = this.engine();
    if (!engine.config()) throw new Error("[not_found] Channel not found");
    return engine;
  }

  // ------------------------------------------------------------------ RPC

  async configure(channel: ChannelView, welcome: boolean): Promise<void> {
    return rpc(() => this.engine().configure({ channel }, { welcome }));
  }

  async removeMember(botId: string): Promise<void> {
    return rpc(() => this.engine().removeMember(botId));
  }

  async getState() {
    return rpc(() => this.ready().state());
  }

  async getThread(threadId: string) {
    return rpc(() => this.ready().thread(threadId));
  }

  /**
   * New Thread. The Thread row exists when this returns; Bot wake-ups (Channel Triggers) run in
   * the background.
   */
  async postThread(input: {
    markdown: string;
    labels?: ThreadLabels;
    attachments?: ChannelAttachment[];
    botId?: string;
    wake?: boolean;
    idempotencyKey?: string;
  }): Promise<{ threadId: string }> {
    return rpc(async () => {
      const engine = this.ready();
      let resolveId!: (id: string) => void;
      const id = new Promise<string>((r) => (resolveId = r));
      this.background(async () => {
        try {
          await engine.postThread({ ...input, onCreated: resolveId });
        } finally {
          resolveId("");
        }
      });
      const threadId = await id;
      if (!threadId) throw new Error("[conflict] Could not open the Thread");
      return { threadId };
    });
  }

  /** The reply is saved when this returns; Bot wake-ups run in the background. */
  async postReply(threadId: string, input: ReplyInput) {
    return rpc(async () => {
      const engine = this.ready();
      if (engine.saveReply(threadId, input).created)
        this.background(() => engine.answerReply(threadId, input.markdown));
      return { ok: true as const };
    });
  }

  /** `post_to_channel` with a Thread id: the Bot replies in that Thread. */
  async postBotReply(threadId: string, botId: string, markdown: string) {
    return rpc(async () => {
      await this.ready().botReply(threadId, botId, markdown);
      return { threadId };
    });
  }

  async setLabels(threadId: string, labels: ThreadLabels) {
    return rpc(async () => {
      const engine = this.ready();
      engine.thread(threadId);
      this.background(() => engine.setLabels(threadId, labels));
      return { ok: true as const };
    });
  }

  async continueRounds(threadId: string, rounds: number) {
    return rpc(async () => {
      const engine = this.ready();
      engine.thread(threadId);
      this.background(() => engine.continueRounds(threadId, rounds));
      return { ok: true as const };
    });
  }

  /** `task-ready` Channel Trigger (M7): a Task became ready; subscribers wake in the background. */
  async taskReady(input: { title: string; taskId: string; threadId?: string; bot?: string }) {
    return rpc(async () => {
      const engine = this.ready();
      this.background(() => engine.taskReady(input));
      return { ok: true as const };
    });
  }

  /** M7: open a Thread about a Task (or add its card to `threadId`). */
  async linkTask(input: { title: string; taskId: string; bot: string; threadId?: string }) {
    return rpc(() => ({ threadId: this.ready().linkTask(input) }));
  }

  async surfaceEvent(event: SurfaceRunEvent): Promise<void> {
    await this.engine().botEvent(event);
  }

  async destroyChannel(): Promise<void> {
    await this.ctx.storage.deleteAll();
    this.engineInstance = null;
  }
}
