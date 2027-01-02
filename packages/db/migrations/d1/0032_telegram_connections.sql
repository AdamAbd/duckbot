CREATE TABLE telegram_connections (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  hook_id TEXT NOT NULL,
  telegram_bot_id TEXT NOT NULL,
  telegram_user_id TEXT,
  created_at INTEGER NOT NULL,
  linked_at INTEGER
);
CREATE UNIQUE INDEX telegram_connections_hook_id_uq ON telegram_connections(hook_id);
CREATE UNIQUE INDEX telegram_connections_bot_id_uq ON telegram_connections(telegram_bot_id);
CREATE UNIQUE INDEX telegram_connections_user_id_uq ON telegram_connections(telegram_user_id);
