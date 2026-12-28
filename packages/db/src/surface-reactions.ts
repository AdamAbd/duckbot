import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/**
 * Reactions of a Group or a Channel: at most one for each author and message. `seq` grows with each change,
 * so a Bot can read what is new since its last Turn.
 */
export const surfaceReactions = (name: string) =>
  sqliteTable(
    name,
    {
      seq: integer("seq").primaryKey({ autoIncrement: true }),
      messageId: text("message_id").notNull(),
      /** `user`, or the id of a Bot. */
      author: text("author").notNull(),
      emoji: text("emoji").notNull(),
    },
    (t) => [uniqueIndex(`${name}_author_idx`).on(t.messageId, t.author)],
  );
