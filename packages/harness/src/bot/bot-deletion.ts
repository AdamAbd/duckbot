import * as schema from "@duckbot/db/user-hub";
import { botAgentName, chatFileKey, type BotDeletion } from "@duckbot/domain";
import { eq, isNull } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import type { ChannelDO } from "../channels/channel-do";
import type { HarnessEnv } from "../env";
import type { GroupDO } from "../groups/group-do";
import { codedError } from "../hub/errors";
import { errorFields, logEvent } from "../observability/log";
import type { DesktopRelay } from "../relay/desktop-relay";
import { deleteStoredFiles } from "../surfaces/stored-files";
import type { BotAgent } from "./bot-agent";

/**
 * Delete Bot (M23): remove every place that keeps data of one Bot. The list of places is in
 * docs/architecture/cloudflare.md "Bot Deletion"; keep both in the same order.
 *
 * The `UserHub` runs it, because its storage and alarm outlive the `BotAgent`. The next step is
 * stored before it runs, and an alarm is set before each step. So a crash or a failed step
 * continues from that step. Every step is safe to repeat.
 */
export const BOT_DELETION_STEPS = [
  /** D1 `bots.deleting_at`: no lookup finds the Bot, so no request, Trigger, or Run reaches it. */
  "block",
  /** Post `Task ready` for Tasks that waited on this Bot. Stop turns, Routines, Heartbeat, Dreaming, and Coding Agent Runs. */
  "stop",
  /** Leave Groups and Channels. The messages stay, with the name. */
  "surfaces",
  /** Vectorize. Needs the Memory ids in the Durable Object, so it runs before `object`. */
  "memory-index",
  /** SQLite and alarms of the `BotAgent`. */
  "object",
  /** R2 attachments, Activity Log archives, and reports. Needs the D1 report rows. */
  "files",
  /** D1 rows of reports and email threads. */
  "directory",
  /** `UserHub`: Desk items, Secret requests, and copies of shared Memories. The shared Profile stays. */
  "hub",
  /** `DesktopRelay`: Run routes. */
  "relay",
  /** The D1 `bots` row. Its foreign keys remove what is left. */
  "record",
] as const;
export type BotDeletionStep = (typeof BOT_DELETION_STEPS)[number];

/** The alarm that continues the work when the Durable Object stops during a step. */
const WATCHDOG_MS = 120_000;
const RETRY_BASE_MS = 5_000;
const RETRY_MAX_MS = 3_600_000;

export interface BotDeletionPorts {
  db: DrizzleSqliteDODatabase<typeof schema>;
  userId: string;
  env: Pick<HarnessEnv, "DB" | "R2">;
  bot(botId: string): Promise<Pick<BotAgent, "prepareDeletion" | "clearMemoryIndex" | "destroyBot">>;
  group(groupId: string): Promise<Pick<GroupDO, "removeMember">>;
  channel(channelId: string): Promise<Pick<ChannelDO, "removeMember">>;
  relay(): Pick<DesktopRelay, "forgetBot">;
  /** One alarm that calls `resume(botId)`. Returns its id. */
  schedule(delayMs: number, botId: string): Promise<string>;
  cancel(scheduleId: string): Promise<unknown>;
  now(): number;
  /** The `BotAgent` keeps a mark that it is deleted. The removal of the account deletes it, and needs the ID. */
  remember(botId: string): void;
  /**
   * The removal of the account goes on: a computer that never confirms the stop of a Run cannot hold it. Then `stop` has
   * this number of tries.
   */
  stopAttempts(): number;
}

export class BotDeletions {
  /** Attempts of this instance. A second request joins the running one. */
  private readonly running = new Map<string, Promise<BotDeletion>>();

  constructor(private readonly p: BotDeletionPorts) {}

  /** Start the deletion, or continue it now. Never throws because of a failed step. */
  async delete(botId: string): Promise<BotDeletion> {
    if (!this.row(botId)) {
      const bot = await this.p.env.DB.prepare("SELECT id FROM bots WHERE user_id = ?1 AND id = ?2")
        .bind(this.p.userId, botId)
        .first();
      if (!bot) throw codedError("not_found", "Bot not found");
      this.p.db
        .insert(schema.botDeletions)
        .values({ botId, step: BOT_DELETION_STEPS[0], startedAt: this.p.now() })
        .onConflictDoNothing()
        .run();
    }
    return this.run(botId);
  }

  /** The alarm. */
  async resume(botId: string): Promise<void> {
    if (!this.row(botId)) return;
    // The running attempt used up this alarm: set the next one, in case the attempt never ends.
    if (this.running.has(botId)) await this.arm(botId, WATCHDOG_MS);
    else await this.run(botId);
  }

  /** On start: a crash between the first write and the first alarm leaves a row without an alarm. */
  async recover(): Promise<void> {
    const rows = this.p.db.select().from(schema.botDeletions).where(isNull(schema.botDeletions.scheduleId)).all();
    for (const { botId } of rows) if (!this.running.has(botId)) await this.arm(botId, RETRY_BASE_MS);
  }

  /** True while the Bot is in deletion: the `UserHub` then stores nothing new for it. */
  has(botId: string): boolean {
    return this.row(botId) !== undefined;
  }

  private row(botId: string) {
    return this.p.db.select().from(schema.botDeletions).where(eq(schema.botDeletions.botId, botId)).get();
  }

  private update(botId: string, set: Partial<typeof schema.botDeletions.$inferInsert>): void {
    this.p.db.update(schema.botDeletions).set(set).where(eq(schema.botDeletions.botId, botId)).run();
  }

  /** Exactly one alarm per Bot: the new one replaces the old one. */
  private async arm(botId: string, delayMs: number): Promise<void> {
    const previous = this.row(botId)?.scheduleId;
    this.update(botId, { scheduleId: await this.p.schedule(delayMs, botId) });
    if (previous) await this.p.cancel(previous);
  }

  private run(botId: string): Promise<BotDeletion> {
    const current = this.running.get(botId);
    if (current) return current;
    const attempt = this.attempt(botId).finally(() => this.running.delete(botId));
    this.running.set(botId, attempt);
    return attempt;
  }

  private async attempt(botId: string): Promise<BotDeletion> {
    const { userId } = this.p;
    for (;;) {
      const row = this.row(botId);
      if (!row) return { status: "deleted" };
      const step = row.step as BotDeletionStep;
      await this.arm(botId, WATCHDOG_MS);
      try {
        await this.steps[step](botId);
      } catch (error) {
        logEvent("warn", "bot.delete_step_failed", { userId, botId, step, ...errorFields(error) });
        if (step !== "stop" || row.attempts + 1 < this.p.stopAttempts()) {
          this.update(botId, { attempts: row.attempts + 1 });
          await this.arm(botId, Math.min(RETRY_BASE_MS * 2 ** row.attempts, RETRY_MAX_MS));
          return { status: "deleting" };
        }
        logEvent("error", "bot.deleted_without_stop", { userId, botId });
      }
      const next = BOT_DELETION_STEPS[BOT_DELETION_STEPS.indexOf(step) + 1];
      if (next) {
        this.update(botId, { step: next, attempts: 0 });
        continue;
      }
      this.p.remember(botId);
      const alarm = this.row(botId)?.scheduleId;
      this.p.db.delete(schema.botDeletions).where(eq(schema.botDeletions.botId, botId)).run();
      if (alarm) await this.p.cancel(alarm);
      logEvent("info", "bot.deleted", { userId, botId });
      return { status: "deleted" };
    }
  }

  // ------------------------------------------------------------------ steps
  // Every statement uses the exact Bot id and the User id, or an id from such a query.

  private sql(query: string, ...values: unknown[]): D1PreparedStatement {
    return this.p.env.DB.prepare(query).bind(this.p.userId, ...values);
  }

  private readonly steps: Record<BotDeletionStep, (botId: string) => Promise<void>> = {
    block: async (botId) => {
      await this.sql(
        "UPDATE bots SET deleting_at = coalesce(deleting_at, ?3) WHERE user_id = ?1 AND id = ?2",
        botId,
        this.p.now(),
      ).run();
    },

    stop: async (botId) => (await this.p.bot(botId)).prepareDeletion(),

    surfaces: async (botId) => {
      const groups = await this.sql(
        "SELECT g.id AS id FROM groups g JOIN group_members m ON m.group_id = g.id WHERE g.user_id = ?1 AND m.bot_id = ?2",
        botId,
      ).all<{ id: string }>();
      for (const { id } of groups.results) {
        // The same rule as a new Group: the Chief of Staff, else the oldest member.
        const next = await this.sql(
          "SELECT b.id AS id FROM group_members m JOIN bots b ON b.id = m.bot_id WHERE b.user_id = ?1 AND m.group_id = ?2 AND b.deleting_at IS NULL ORDER BY b.role = 'chief-of-staff' DESC, b.created_at LIMIT 1",
          id,
        ).first<{ id: string }>();
        const lead = next?.id ?? null;
        await (await this.p.group(id)).removeMember(botId, lead);
        await this.p.env.DB.batch([
          this.sql(
            "UPDATE groups SET lead_bot_id = ?4 WHERE user_id = ?1 AND id = ?2 AND lead_bot_id = ?3",
            id,
            botId,
            lead,
          ),
          this.p.env.DB.prepare("DELETE FROM group_members WHERE group_id = ?1 AND bot_id = ?2").bind(id, botId),
        ]);
      }
      const channels = await this.sql(
        "SELECT c.id AS id FROM channels c JOIN channel_members m ON m.channel_id = c.id WHERE c.user_id = ?1 AND m.bot_id = ?2",
        botId,
      ).all<{ id: string }>();
      for (const { id } of channels.results) {
        await (await this.p.channel(id)).removeMember(botId);
        await this.p.env.DB.prepare("DELETE FROM channel_members WHERE channel_id = ?1 AND bot_id = ?2")
          .bind(id, botId)
          .run();
      }
    },

    "memory-index": async (botId) => (await this.p.bot(botId)).clearMemoryIndex(),

    object: async (botId) => (await this.p.bot(botId)).destroyBot(),

    files: async (botId) => {
      const { R2 } = this.p.env;
      const { userId } = this.p;
      // The trailing slash keeps `bot_1` apart from `bot_10`.
      for (const prefix of [chatFileKey(userId, botId, ""), `archive/${userId}/${botId}/`]) {
        await deleteStoredFiles(R2, prefix);
      }
      const reports = await this.sql(
        "SELECT r2_key AS key FROM reports WHERE user_id = ?1 AND bot_id = ?2",
        botId,
      ).all<{
        key: string;
      }>();
      for (const { key } of reports.results) await R2.delete(key);
    },

    directory: async (botId) => {
      await this.p.env.DB.batch([
        this.sql("DELETE FROM reports WHERE user_id = ?1 AND bot_id = ?2", botId),
        this.sql(
          "DELETE FROM email_messages WHERE user_id = ?1 AND email_thread_id IN (SELECT id FROM email_threads WHERE user_id = ?1 AND bot_id = ?2)",
          botId,
        ),
        this.sql("DELETE FROM email_threads WHERE user_id = ?1 AND bot_id = ?2", botId),
      ]);
    },

    hub: async (botId) => {
      for (const table of [schema.deskItems, schema.secretRequests, schema.sharedMemories]) {
        this.p.db.delete(table).where(eq(table.botId, botId)).run();
      }
      // The Profile belongs to the User: only the reference to its last writer goes.
      this.p.db
        .update(schema.sharedProfile)
        .set({ updatedByBotId: "" })
        .where(eq(schema.sharedProfile.updatedByBotId, botId))
        .run();
    },

    relay: async (botId) => this.p.relay().forgetBot(botAgentName(this.p.userId, botId)),

    record: async (botId) => {
      await this.sql("DELETE FROM bots WHERE user_id = ?1 AND id = ?2", botId).run();
    },
  };
}
