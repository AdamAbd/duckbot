import { backupPage, gateBackup, pause, resume, type Lease } from "../account/backup";
import { agentStub } from "../rpc";
import { failEvent, guardEvents } from "../observability/events";
import { activity, deliverActivity, type PendingActivity } from "../observability/activity";
import {
  botAgentName,
  userHubName,
  type ChannelView,
  type SentChatFile,
  type SurfaceCard,
  type ThreadLabels,
} from "@duckbot/domain";
import { migrateDurableObject, readChatPosition } from "@duckbot/db";
import * as schema from "@duckbot/db/channel";
import { Agent, type Connection, type ConnectionContext } from "agents";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/durable-sqlite";
import type { BotAgent } from "../bot/bot-agent";
import { CHANNEL_TABLES, readExportPage, type ChannelTable, type ExportPage } from "../data-download/tables";
import type { HarnessEnv } from "../env";
import { codedError, rpc } from "../hub/errors";
import type { UserHub } from "../hub/user-hub";
import { errorFields, logEvent } from "../observability/log";
import { cardLine, Conversation, CONVERSATION_RETRY_SECONDS } from "../surfaces/conversation";
import { SurfaceWork } from "../surfaces/surface-work";
import {
  hasLiveChat,
  trackChat,
  closeAllSockets,
  closeSessionSockets,
  encodeSyncEvent,
  sessionTags,
  SYNC_EVENTS,
} from "../surfaces/ws-hub";
import { savedPictures, type SurfaceRunEvent } from "../team/surface";
import { ChannelEngine, type LinkTaskInput, type ReplyInput } from "./channel-engine";

/**
 * One Durable Object per Channel (`/channels/<id>`), name `userId:channelId` built by the Worker
 * from the authenticated session and the D1 Channel row. Hibernatable WebSocket: broadcasts
 * `duckbot.channel-updated` with the changed posts and Reply Summaries.
 */
export class ChannelDO extends Agent<HarnessEnv> {
  private engineInstance: ChannelEngine | null = null;
  private conversationInstance: Conversation | null = null;
  private destroyed = false;
  private readonly work = new SurfaceWork({
    kind: "channel",
    id: () => this.ids.channelId,
    bot: (botId) => this.bot(botId),
    keepAlive: (work) => this.keepAliveWhile(work),
  });

  override onError(_connectionOrError: unknown, _error?: unknown): never {
    failEvent("ChannelDO.error");
  }

  override onStart(): void {
    migrateDurableObject(this.ctx.storage, schema.migrations);
    this.conversation().start();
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
      let previous = readChatPosition(this.ctx.storage);
      this.engineInstance = new ChannelEngine(db, {
        userPosted: () => this.background(() => this.syncActivity(activity())),
        startRun: (botId, input) => this.work.start(botId, input),
        stopRun: (botId, runId) => this.work.stopRun(botId, runId),
        stopAll: (botIds) => this.work.stopAll(botIds),
        putDesk: async (item) => {
          // The User reads the reply in the open Channel, so no notification.
          await (await this.hub()).putDeskItem({ ...item, notify: !hasLiveChat(this.ctx, this.getConnections()) });
        },
        changed: (threadId, handoffBot) => {
          const position = readChatPosition(this.ctx.storage);
          const rows = this.engine().takeChange(threadId);
          const change = rows && { ...rows, previous, position, handoffBot };
          previous = position;
          this.broadcast(
            encodeSyncEvent(SYNC_EVENTS.channelUpdated, { channelId: this.ids.channelId, threadId, change }),
          );
          void this.conversation().changed();
        },
        now: () => Date.now(),
      });
    }
    return this.engineInstance;
  }

  private bot(botId: string): Promise<DurableObjectStub<BotAgent>> {
    return agentStub(
      this.env.BotAgent as unknown as DurableObjectNamespace<BotAgent>,
      botAgentName(this.ids.userId, botId),
    );
  }

  private hub(): Promise<DurableObjectStub<UserHub>> {
    return agentStub(this.env.UserHub as unknown as DurableObjectNamespace<UserHub>, userHubName(this.ids.userId));
  }

  /** This Channel in the sidebar: the posts of all its Threads together. */
  private conversation(): Conversation {
    return (this.conversationInstance ??= new Conversation({
      kv: this.ctx.storage.kv,
      db: this.env.DB,
      table: "channels",
      userId: this.ids.userId,
      id: this.ids.channelId,
      recent: (limit) =>
        drizzle(this.ctx.storage, { schema })
          .select()
          .from(schema.posts)
          // Insert order. `seq` counts inside one Thread only.
          .orderBy(sql`rowid desc`)
          .limit(limit)
          .all()
          .map((r) => ({
            at: r.createdAt,
            from: r.authorKind,
            text: r.markdown,
            other:
              ((r.attachments as SentChatFile[]) ?? []).map((f) => f.name).join(", ") ||
              cardLine((r.cards as SurfaceCard[])[0], savedPictures(r.pictures).pictures),
          })),
      redact: async (text) => (await this.hub()).redactVaultValues(text),
      announce: (read, summary) =>
        this.broadcast(
          encodeSyncEvent(SYNC_EVENTS.conversationUpdated, { kind: "channel", id: this.ids.channelId, read, summary }),
        ),
      retry: () => this.schedule(CONVERSATION_RETRY_SECONDS, "syncConversation"),
      active: () => !this.destroyed,
    }));
  }

  override getConnectionTags(_connection: Connection, { request }: ConnectionContext): string[] {
    return sessionTags(request);
  }

  /** The User logged out these sessions (#226). */
  async closeSessions(sessionIds: string[]): Promise<void> {
    closeSessionSockets(this, sessionIds);
  }

  override onConnect(connection: Connection): void {
    trackChat(this.ctx, connection);
    connection.send(
      encodeSyncEvent(SYNC_EVENTS.hello, {
        position: readChatPosition(this.ctx.storage),
        channelId: this.ids.channelId,
        activeTurns: [],
        presence: true,
      }),
    );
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
    return rpc(() => {
      if (!channel.archived) {
        this.destroyed = false;
        this.work.open();
      }
      this.engine().configure({ channel }, { welcome });
    });
  }

  async removeMember(botId: string): Promise<void> {
    return rpc(() => this.engine().removeMember(botId));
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

  /** The User sees the posts up to this time (ms). */
  async readConversation(upTo: number): Promise<void> {
    await this.conversation().read(upTo);
  }

  async getState(page?: string) {
    return rpc(() => ({ ...this.ready().state(page), position: readChatPosition(this.ctx.storage) }));
  }

  async getThread(threadId: string, page?: string) {
    return rpc(() => ({ ...this.ready().thread(threadId, page), position: readChatPosition(this.ctx.storage) }));
  }

  /**
   * New Thread. The Thread row exists when this returns; Bot wake-ups (Channel Triggers) run in
   * the background.
   */
  async postThread(input: {
    markdown: string;
    labels?: ThreadLabels;
    attachments?: SentChatFile[];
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
      if (engine.saveReply(threadId, input).created) {
        this.background(() => this.syncActivity(activity()));
        this.background(() => engine.answerReply(threadId, input.markdown, input.attachments));
      }
      return { ok: true as const };
    });
  }

  /** For `Read aloud`. */
  async savedReply(messageId: string) {
    return rpc(() => this.ready().savedReply(messageId));
  }

  /** The reaction of the User on one message of this Channel. It starts no Run. */
  async setReaction(messageId: string, emoji: string | null) {
    return rpc(() => this.ready().setReaction(messageId, emoji));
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
      engine.requireOpen();
      this.background(() => engine.setLabels(threadId, labels));
      return { ok: true as const };
    });
  }

  async continueRounds(threadId: string, rounds: number) {
    return rpc(async () => {
      const engine = this.ready();
      engine.thread(threadId);
      engine.requireOpen();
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
  async linkTask(input: LinkTaskInput) {
    return rpc(() => ({ threadId: this.ready().linkTask(input) }));
  }

  async surfaceEvent(event: SurfaceRunEvent): Promise<void> {
    await this.engine().botEvent(event);
  }

  /** One page for `Download your data` (M42). */
  async exportPage(table: ChannelTable, after: number): Promise<ExportPage> {
    return rpc(() => {
      if (this.destroyed) throw codedError("not_found", "Channel not found");
      return readExportPage(this.ctx.storage.sql, CHANNEL_TABLES[table], after);
    });
  }

  /** Delete, first step: stop all work for this Channel. Safe to repeat. */
  async stopWork(): Promise<void> {
    await this.work.stopForDeletion(() => this.engine().close());
  }

  /** `Delete account`: the queue is empty and all work stops. The Channel stays as it is. Safe to repeat. */
  async stopForAccount(): Promise<void> {
    closeAllSockets(this);
    await this.work.stopForDeletion(() => this.engine().halt());
    this.work.open();
  }

  /** Delete: drop every Thread (the Worker deletes the D1 rows). */
  async destroyChannel(): Promise<void> {
    this.destroyed = true;
    await this.ctx.storage.deleteAll();
    this.engineInstance = null;
  }

  /** The removal of the account (M42), after `destroyChannel`: also the tables that a new start of this object made. */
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

gateBackup(ChannelDO.prototype);
guardEvents(
  "ChannelDO",
  ChannelDO.prototype,
  ["onStart", "getConnectionTags", "onConnect"],
  ["syncConversation", "syncActivity"],
);
