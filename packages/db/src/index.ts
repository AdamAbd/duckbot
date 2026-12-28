/**
 * @duckbot/db — Drizzle schemas and migrations.
 * - `@duckbot/db/d1`: D1 directory and Better Auth tables (Worker only).
 * - `@duckbot/db/bot-agent`: `BotAgent` DO SQLite tables + embedded migrations.
 * - `@duckbot/db/user-hub`: `UserHub` DO SQLite tables + embedded migrations.
 * - `@duckbot/db/group`, `@duckbot/db/channel`: `GroupDO` and `ChannelDO` SQLite tables (M6).
 */
export { surfaceReactions } from "./surface-reactions";
export { migrateDurableObject, type DoMigration, type DoSqlStorage } from "./do-migrate";
