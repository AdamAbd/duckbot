// SQLite schema of one `ChannelDO` Durable Object (one per Channel, name `userId:channelId`).
// Owns: Threads (`Channel -> Thread -> Message`), labels, Round Limit state per Thread, and Bots
// working now. Channel directory rows (name, members, subscriptions) live in D1.
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { surfaceReactions } from "../surface-reactions";

const ms = (name: string) => integer(name, { mode: "number" });

export const state = sqliteTable("channel_state", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).notNull(),
  updatedAt: ms("updated_at").notNull(),
});

export const threads = sqliteTable(
  "channel_threads",
  {
    id: text("id").primaryKey(),
    openingPostId: text("opening_post_id").notNull(),
    /** JSON `ThreadLabels`. */
    labels: text("labels", { mode: "json" }).notNull(),
    /** Consecutive Bot replies since the last User reply (Round Limit). */
    botStreak: integer("bot_streak").default(0).notNull(),
    /** Extra rounds the User allowed after the Round Limit. */
    extraRounds: integer("extra_rounds").default(0).notNull(),
    roundLimitReached: integer("round_limit_reached", { mode: "boolean" }).default(false).notNull(),
    createdAt: ms("created_at").notNull(),
    updatedAt: ms("updated_at").notNull(),
  },
  (t) => [index("channel_threads_created_idx").on(t.createdAt)],
);

export const posts = sqliteTable(
  "channel_posts",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id").notNull(),
    seq: integer("seq").notNull(),
    authorKind: text("author_kind", { enum: ["user", "bot", "system"] }).notNull(),
    botId: text("bot_id"),
    markdown: text("markdown").notNull(),
    /** JSON `SentChatFile[]`. */
    attachments: text("attachments", { mode: "json" }).notNull(),
    /** JSON `SurfaceCard[]`. */
    cards: text("cards", { mode: "json" }).notNull(),
    runId: text("run_id"),
    createdAt: ms("created_at").notNull(),
    /** Key that the client made for this message. A retry with the same key saves nothing. */
    idempotencyKey: text("idempotency_key"),
    /** JSON `StoredQuote`: what this message of the User replies to. */
    quote: text("quote", { mode: "json" }),
    /** The Run of `runId` has steps, and this is its last bubble: `Show steps` is here. */
    hasSteps: integer("has_steps", { mode: "boolean" }).default(false).notNull(),
    /** JSON `PictureView[]`: the pictures of this reply. The Bot has the full record. */
    pictures: text("pictures", { mode: "json" }),
    /** JSON `SurfaceProblem`: why the Bot failed, or why its Backup Model answered. */
    problem: text("problem", { mode: "json" }),
  },
  (t) => [
    index("channel_posts_thread_idx").on(t.threadId, t.seq),
    uniqueIndex("channel_posts_idempotency_idx").on(t.idempotencyKey),
  ],
);

/** Bots working on a reply now. */
export const work = sqliteTable("channel_work", {
  runId: text("run_id").primaryKey(),
  botId: text("bot_id").notNull(),
  threadId: text("thread_id").notNull(),
  status: text("status", { enum: ["working", "waiting"] }).notNull(),
  step: text("step"),
  /** False: this reply may not wake other Bots by mention. */
  chain: integer("chain", { mode: "boolean" }).notNull(),
  postId: text("post_id"),
  startedAt: ms("started_at").notNull(),
});

export const reactions = surfaceReactions("channel_reactions");
