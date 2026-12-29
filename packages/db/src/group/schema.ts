// SQLite schema of one `GroupDO` Durable Object (one per Group, name `userId:groupId`).
// Owns: Group messages, the Responder queue, Round Limit state, and Bots working now.
// Group directory rows (name, members, Responder Mode) live in D1 `groups` / `group_members`.
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { surfaceReactions } from "../surface-reactions";

const ms = (name: string) => integer(name, { mode: "number" });

export const state = sqliteTable("group_state", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).notNull(),
  updatedAt: ms("updated_at").notNull(),
});

export const messages = sqliteTable(
  "group_messages",
  {
    id: text("id").primaryKey(),
    seq: integer("seq").notNull(),
    authorKind: text("author_kind", { enum: ["user", "bot", "system"] }).notNull(),
    botId: text("bot_id"),
    text: text("text").notNull(),
    kind: text("kind", { enum: ["normal", "intro", "notice"] }).notNull(),
    /** JSON `SurfaceCard[]`. */
    cards: text("cards", { mode: "json" }).notNull(),
    /** JSON string[] (Suggestion Chips). */
    chips: text("chips", { mode: "json" }).notNull(),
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
    index("group_messages_seq_idx").on(t.seq),
    uniqueIndex("group_messages_idempotency_idx").on(t.idempotencyKey),
  ],
);

/** Bots that should reply next, in order (Responder Modes). */
export const queue = sqliteTable("group_queue", {
  seq: integer("seq").primaryKey({ autoIncrement: true }),
  botId: text("bot_id").notNull(),
  /** `reply` (normal), `summary` (Request summary). */
  purpose: text("purpose", { enum: ["reply", "summary"] }).notNull(),
  /** False: this reply may not wake other Bots by mention (`All` mode, summaries). */
  chain: integer("chain", { mode: "boolean" }).notNull(),
});

/** Bots working on a reply now (Worked Trace rows with `actor`). */
export const work = sqliteTable("group_work", {
  runId: text("run_id").primaryKey(),
  botId: text("bot_id").notNull(),
  status: text("status", { enum: ["working", "waiting"] }).notNull(),
  step: text("step"),
  purpose: text("purpose", { enum: ["reply", "summary"] }).notNull(),
  chain: integer("chain", { mode: "boolean" }).notNull(),
  /** Message id holding the Approval cards of a waiting reply. */
  messageId: text("message_id"),
  startedAt: ms("started_at").notNull(),
});

export const reactions = surfaceReactions("group_reactions");
