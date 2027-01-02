import { backupPage, gateBackup, pause, resume, type Lease } from "../account/backup";
import { agentStub } from "../rpc";
import { failEvent, guardEvents } from "../observability/events";
import { activity, deliverActivity, type PendingActivity } from "../observability/activity";
import {
  botAgentName,
  splitChatFiles,
  userHubName,
  type GroupRoute,
  type GroupView,
  type MemberBot,
  type Quote,
  type SentChatFile,
  type SurfaceCard,
} from "@duckbot/domain";
import { migrateDurableObject, readChatPosition } from "@duckbot/db";
import * as schema from "@duckbot/db/group";
import { Agent, type Connection, type ConnectionContext } from "agents";
import { desc } from "drizzle-orm";
import { drizzle } from "drizzle-orm/durable-sqlite";
import type { BotAgent } from "../bot/bot-agent";
import { GROUP_TABLES, readExportPage, type GroupTable, type ExportPage } from "../data-download/tables";
import type { HarnessEnv } from "../env";
import { codedError, rpc } from "../hub/errors";
import type { UserHub } from "../hub/user-hub";
import { errorFields, logEvent } from "../observability/log";
import { cardLine, Conversation, CONVERSATION_RETRY_SECONDS } from "../surfaces/conversation";
import { SurfaceWork } from "../surfaces/surface-work";
import { closeAllSockets, closeSessionSockets, encodeSyncEvent, sessionTags, SYNC_EVENTS } from "../surfaces/ws-hub";
import { savedPictures, type SurfaceRunEvent } from "../team/surface";
import { GroupEngine, type GroupConfig } from "./group-engine";

/**
 * One Durable Object per Group (`/groups/<id>`), name `userId:groupId` built by the Worker from the
 * authenticated session and the D1 Group row (never from URL parameters alone). Hibernatable
 * WebSocket with the same sync frame family as `BotAgent`: the Group broadcasts
 * `duckbot.group-updated` with the changed messages and the current round.
 */
export class GroupDO extends Agent<HarnessEnv> {
  private engineInstance: GroupEngine | null = null;
  private conversationInstance: Conversation | null = null;
  private destroyed = false;
  private readonly work = new SurfaceWork({
    kind: "group",
    id: () => this.ids.groupId,
    bot: (botId) => this.bot(botId),
    keepAlive: (work) => this.keepAliveWhile(work),
  });

  override onError(_connectionOrError: unknown, _error?: unknown): never {
    failEvent("GroupDO.error");
  }

  override onStart(): void {
    migrateDurableObject(this.ctx.storage, schema.migrations);
    this.conversation().start();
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
      let previous = readChatPosition(this.ctx.storage);
      this.engineInstance = new GroupEngine(db, {
        startRun: (botId, input) => this.work.start(botId, input),
        stopRun: (botId, runId) => this.work.stopRun(botId, runId),
        stopAll: (botIds) => this.work.stopAll(botIds),
        route: (text, members) => this.route(text, members),
        changed: (handoffBot) => {
          const position = readChatPosition(this.ctx.storage);
          const rows = this.engine().takeChange();
          const change = rows && { ...rows, previous, position, handoffBot };
          previous = position;
          this.broadcast(encodeSyncEvent(SYNC_EVENTS.groupUpdated, { groupId: this.ids.groupId, change }));
          void this.conversation().changed();
        },
        now: () => Date.now(),
      });
    }
    return this.engineInstance;
  }

  /** This Group in the sidebar. */
  private conversation(): Conversation {
    return (this.conversationInstance ??= new Conversation({
      kv: this.ctx.storage.kv,
      db: this.env.DB,
      table: "groups",
      userId: this.ids.userId,
      id: this.ids.groupId,
      recent: (limit) =>
        drizzle(this.ctx.storage, { schema })
          .select()
          .from(schema.messages)
          .orderBy(desc(schema.messages.seq))
          .limit(limit)
          .all()
          .map((r) => {
            const { text, files } = r.authorKind === "user" ? splitChatFiles(r.text) : { text: r.text, files: [] };
            return {
              at: r.createdAt,
              from: r.authorKind,
              text,
              other:
                files.map((f) => f.name).join(", ") ||
                cardLine((r.cards as SurfaceCard[])[0], savedPictures(r.pictures).pictures),
            };
          }),
      redact: async (text) => {
        const hub = await agentStub(
          this.env.UserHub as unknown as DurableObjectNamespace<UserHub>,
          userHubName(this.ids.userId),
        );
        return hub.redactVaultValues(text);
      },
      announce: (read, summary) =>
        this.broadcast(
          encodeSyncEvent(SYNC_EVENTS.conversationUpdated, { kind: "group", id: this.ids.groupId, read, summary }),
        ),
      retry: () => this.schedule(CONVERSATION_RETRY_SECONDS, "syncConversation"),
      active: () => !this.destroyed,
    }));
  }

  private bot(botId: string): Promise<DurableObjectStub<BotAgent>> {
    return agentStub(
      this.env.BotAgent as unknown as DurableObjectNamespace<BotAgent>,
      botAgentName(this.ids.userId, botId),
    );
  }

  private async route(text: string, members: ReadonlyArray<MemberBot>): Promise<GroupRoute> {
    const lead = this.engine().config()?.group.leadBotId ?? members[0]?.id;
    if (!lead) return null;
    return (await this.bot(lead)).routeGroup(text, [...members], this.ids.groupId);
  }

  override getConnectionTags(_connection: Connection, { request }: ConnectionContext): string[] {
    return sessionTags(request);
  }

  /** The User logged out these sessions (#226). */
  async closeSessions(sessionIds: string[]): Promise<void> {
    closeSessionSockets(this, sessionIds);
  }

  override onConnect(connection: Connection): void {
    connection.send(
      encodeSyncEvent(SYNC_EVENTS.hello, {
        activeTurns: [],
        position: readChatPosition(this.ctx.storage),
        groupId: this.ids.groupId,
      }),
    );
  }

  /** Long work (Bot replies) continues after the RPC returns. */
  private background(work: () => Promise<unknown>): void {
    void this.keepAliveWhile(work).catch((error: unknown) =>
      logEvent("warn", "group.background_failed", { groupId: this.ids.groupId, ...errorFields(error) }),
    );
  }

  // ------------------------------------------------------------------ RPC

  async configure(group: GroupView, userFirstName: string, introduce: boolean): Promise<void> {
    return rpc(() => {
      if (!group.archived) {
        this.destroyed = false;
        this.work.open();
      }
      this.engine().configure({ group, userFirstName } satisfies GroupConfig, { introduce });
    });
  }

  async removeMember(botId: string, nextLeadBotId: string | null): Promise<void> {
    return rpc(() => this.engine().removeMember(botId, nextLeadBotId));
  }

  /** Alarm after a failed D1 write, and the first copy of a conversation from an earlier version. */
  async syncConversation(): Promise<void> {
    await this.conversation().synchronize();
  }

  /** Retry only the count. Never repeat a message or a Run. */
  async syncActivity(event: PendingActivity): Promise<void> {
    if (this.destroyed) return;
    await deliverActivity(this.env.DB, this.ids.userId, event, async () => {
      if (!this.destroyed) await this.schedule(60, "syncActivity", event);
    });
  }

  /** The User sees the messages up to this time (ms). */
  async readConversation(upTo: number): Promise<void> {
    await this.conversation().read(upTo);
  }

  async getState(page?: string) {
    return rpc(() => ({ ...this.engine().state(page), position: readChatPosition(this.ctx.storage) }));
  }

  /** The message is saved when this returns; the Bot replies run in the background. */
  async postMessage(text: string, idempotencyKey?: string, files: SentChatFile[] = [], quote?: Quote) {
    return rpc(async () => {
      const engine = this.engine();
      if (engine.saveUserMessage(text, idempotencyKey, files, quote)) {
        this.background(() => this.syncActivity(activity()));
        this.background(() => engine.answerUser(text, files));
      }
      return { ok: true as const };
    });
  }

  /** For `Read aloud`. */
  async savedReply(messageId: string) {
    return rpc(() => this.engine().savedReply(messageId));
  }

  /** The reaction of the User on one message of this Group. It starts no Run. */
  async setReaction(messageId: string, emoji: string | null) {
    return rpc(() => this.engine().setReaction(messageId, emoji));
  }

  async continueRounds(rounds: number) {
    return rpc(async () => {
      this.engine().requireOpen();
      this.background(() => this.engine().continueRounds(rounds));
      return { ok: true as const };
    });
  }

  async requestSummary() {
    return rpc(async () => {
      this.engine().requireOpen();
      this.background(() => this.engine().requestSummary());
      return { ok: true as const };
    });
  }

  /** From a member `BotAgent` (Surface Run progress). */
  async surfaceEvent(event: SurfaceRunEvent): Promise<void> {
    await this.engine().botEvent(event);
  }

  /** One page for `Download your data` (M42). */
  async exportPage(table: GroupTable, after: number): Promise<ExportPage> {
    return rpc(() => {
      if (this.destroyed) throw codedError("not_found", "Group not found");
      return readExportPage(this.ctx.storage.sql, GROUP_TABLES[table], after);
    });
  }

  /** Delete, first step: stop all work for this Group. Safe to repeat. */
  async stopWork(): Promise<void> {
    await this.work.stopForDeletion(() => this.engine().close());
  }

  /** `Delete account`: the queue is empty and all work stops. The Group stays as it is. Safe to repeat. */
  async stopForAccount(): Promise<void> {
    closeAllSockets(this);
    await this.work.stopForDeletion(() => this.engine().halt());
    this.work.open();
  }

  /** Delete: drop every message (the Worker deletes the D1 rows). */
  async destroyGroup(): Promise<void> {
    this.destroyed = true;
    await this.ctx.storage.deleteAll();
    this.engineInstance = null;
  }

  /** The removal of the account (M42), after `destroyGroup`: also the tables that a new start of this object made. */
  async eraseForAccount(): Promise<void> {
    this.destroyed = true;
    await this.destroy();
  }
  override async alarm() {
    await super.alarm();
  }

  async pauseBackup(lease: Lease) {
    pause(this.ctx.storage, lease, await this.ctx.storage.getAlarm());
  }
  async readBackup(id: string, cursor?: string) {
    return backupPage(this.ctx.storage, id, cursor);
  }
  async resumeBackup(id: string) {
    resume(this.ctx.storage, id);
  }
}

gateBackup(GroupDO.prototype);
guardEvents(
  "GroupDO",
  GroupDO.prototype,
  ["onStart", "getConnectionTags", "onConnect"],
  ["syncConversation", "syncActivity"],
);
