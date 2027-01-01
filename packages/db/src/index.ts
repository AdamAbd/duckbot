/**
 * @duckbot/db — Drizzle schemas and migrations.
 * - `@duckbot/db/d1`: D1 directory and Better Auth tables (Worker only).
 * - `@duckbot/db/bot-agent`: `BotAgent` DO SQLite tables + embedded migrations.
 * - `@duckbot/db/user-hub`: `UserHub` DO SQLite tables + embedded migrations.
 * - `@duckbot/db/group`, `@duckbot/db/channel`: `GroupDO` and `ChannelDO` SQLite tables (M6).
 */
export { surfaceReactions } from "./surface-reactions";
export { migrateDurableObject, type DoMigration, type DoSqlStorage } from "./do-migrate";

/** Read in the same synchronous operation as the messages or the connection greeting. */
export function readChatPosition(storage: Pick<import("./do-migrate").DoSqlStorage, "sql">): number {
  const row = storage.sql.exec("SELECT position FROM chat_position").toArray()[0] as { position: number } | undefined;
  return row?.position ?? 0;
}
