import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "./db";

/** A closed link or an account in deletion must also lose its maker label on existing copies. */
export function activeShares() {
  const { bots, botShares, user } = schema;
  return db
    .select({ id: botShares.id, snapshot: botShares.snapshot, makerName: user.name })
    .from(botShares)
    .innerJoin(bots, eq(bots.id, botShares.botId))
    .innerJoin(user, eq(user.id, bots.userId))
    .where(and(isNull(bots.deletingAt), isNull(user.deletionAt), isNull(user.deletionStartedAt)))
    .as("active_shares");
}

/** Some accounts use an email address as the display name. Never expose it on a link. */
export function makerLabel(value: string | null) {
  const makerName = value?.trim();
  return makerName && !makerName.includes("@") ? { makerName } : {};
}
