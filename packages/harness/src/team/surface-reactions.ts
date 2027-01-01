import type { surfaceReactions } from "@duckbot/db";
import type { SurfaceReaction } from "@duckbot/domain";
import { and, asc, eq, gt, inArray, max } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";

export interface StoredReaction {
  seq: number;
  messageId: string;
  /** `user`, or the id of a Bot. */
  author: string;
  emoji: string;
}

/** The reactions of one Group or one Channel: at most one for each author and message. */
export class SurfaceReactions {
  constructor(
    private readonly db: DrizzleSqliteDODatabase<Record<string, unknown>>,
    private readonly table: ReturnType<typeof surfaceReactions>,
  ) {}

  /** By message id, the oldest first. */
  all(ids?: string[]): Map<string, StoredReaction[]> {
    const byMessage = new Map<string, StoredReaction[]>();
    for (const row of this.db
      .select()
      .from(this.table)
      .where(ids && inArray(this.table.messageId, ids))
      .orderBy(asc(this.table.seq))
      .all())
      byMessage.set(row.messageId, [...(byMessage.get(row.messageId) ?? []), row]);
    return byMessage;
  }

  of(messageId: string): StoredReaction[] {
    return this.db
      .select()
      .from(this.table)
      .where(eq(this.table.messageId, messageId))
      .orderBy(asc(this.table.seq))
      .all();
  }

  /** The reactions of the User after the change `seq`. */
  fromUserSince(seq: number): StoredReaction[] {
    return this.db
      .select()
      .from(this.table)
      .where(and(eq(this.table.author, "user"), gt(this.table.seq, seq)))
      .orderBy(asc(this.table.seq))
      .all();
  }

  lastSeq(): number {
    return (
      this.db
        .select({ seq: max(this.table.seq) })
        .from(this.table)
        .get()?.seq ?? 0
    );
  }

  /** False when nothing changed. */
  set(messageId: string, author: string, emoji: string | null): boolean {
    const own = and(eq(this.table.messageId, messageId), eq(this.table.author, author));
    if ((this.db.select().from(this.table).where(own).get()?.emoji ?? null) === emoji) return false;
    this.db.delete(this.table).where(own).run();
    if (emoji) this.db.insert(this.table).values({ messageId, author, emoji }).run();
    return true;
  }
}

/** For a Surface. `nameOf`: the name of a Bot that is no longer a member. */
export function reactionViews(
  rows: readonly StoredReaction[],
  nameOf: (botId: string) => string | undefined,
): SurfaceReaction[] {
  return rows.map(({ author, emoji }) => {
    if (author === "user") return { author: "user", emoji };
    const name = nameOf(author);
    return { author: "bot", emoji, botId: author, ...(name ? { name } : {}) };
  });
}
