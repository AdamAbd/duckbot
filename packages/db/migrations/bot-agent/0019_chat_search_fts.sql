CREATE VIRTUAL TABLE messages_fts USING fts5(
	content,
	thread_id UNINDEXED,
	message_id UNINDEXED,
	tokenize = 'unicode61 remove_diacritics 2'
);
--> statement-breakpoint
CREATE TABLE messages_fts_state (
	id INTEGER PRIMARY KEY CHECK (id = 1),
	last_rowid INTEGER NOT NULL DEFAULT 0,
	done INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE messages_fts_dirty (
	msg_rowid INTEGER PRIMARY KEY
);
--> statement-breakpoint
CREATE TRIGGER messages_fts_ai AFTER INSERT ON messages
BEGIN
	INSERT OR IGNORE INTO messages_fts_dirty(msg_rowid) VALUES (NEW.rowid);
END;
--> statement-breakpoint
CREATE TRIGGER messages_fts_au AFTER UPDATE OF parts, delivery, role, thread_id ON messages
BEGIN
	DELETE FROM messages_fts WHERE rowid = OLD.rowid;
	INSERT OR IGNORE INTO messages_fts_dirty(msg_rowid) VALUES (NEW.rowid);
END;
--> statement-breakpoint
CREATE TRIGGER messages_fts_ad AFTER DELETE ON messages
BEGIN
	DELETE FROM messages_fts WHERE rowid = OLD.rowid;
	DELETE FROM messages_fts_dirty WHERE msg_rowid = OLD.rowid;
END;
