import { reactions } from "@duckbot/db/bot-agent";
import type { Reaction } from "@duckbot/domain";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";

/** The reactions of one Bot: at most one for each author and message. A row can come before its message. */
export class ReactionStore {
  constructor(private readonly db: DrizzleSqliteDODatabase<Record<string, unknown>>) {}

  /** By message id. */
  all(ids?: string[]): Map<string, Reaction[]> {
    const byMessage = new Map<string, Reaction[]>();
    for (const { messageId, author, emoji } of this.db
      .select()
      .from(reactions)
      .where(ids ? inArray(reactions.messageId, ids) : undefined)
      .orderBy(desc(reactions.author))
      .all())
      byMessage.set(messageId, [...(byMessage.get(messageId) ?? []), { author, emoji }]);
    return byMessage;
  }

  of(messageId: string): Reaction[] {
    return this.db
      .select({ author: reactions.author, emoji: reactions.emoji })
      .from(reactions)
      .where(eq(reactions.messageId, messageId))
      .orderBy(desc(reactions.author))
      .all();
  }

  /** False when nothing changed. */
  set(messageId: string, author: Reaction["author"], emoji: string | null): boolean {
    if ((this.of(messageId).find((r) => r.author === author)?.emoji ?? null) === emoji) return false;
    this.delete(messageId, author);
    if (emoji) this.db.insert(reactions).values({ messageId, author, emoji, createdAt: Date.now() }).run();
    return true;
  }

  /** Without `author`: all reactions of the message. */
  delete(messageId: string, author?: Reaction["author"]): void {
    const own = eq(reactions.messageId, messageId);
    this.db
      .delete(reactions)
      .where(author ? and(own, eq(reactions.author, author)) : own)
      .run();
  }
}
