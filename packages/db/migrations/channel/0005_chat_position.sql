CREATE TABLE chat_position (position INTEGER NOT NULL);
--> statement-breakpoint
CREATE TRIGGER channel_state_position_insert AFTER INSERT ON channel_state
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER channel_state_position_update AFTER UPDATE ON channel_state
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER channel_state_position_delete AFTER DELETE ON channel_state
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER channel_posts_position_insert AFTER INSERT ON channel_posts
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER channel_posts_position_update AFTER UPDATE ON channel_posts
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER channel_posts_position_delete AFTER DELETE ON channel_posts
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER channel_threads_position_insert AFTER INSERT ON channel_threads
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER channel_threads_position_update AFTER UPDATE ON channel_threads
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER channel_threads_position_delete AFTER DELETE ON channel_threads
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER channel_work_position_insert AFTER INSERT ON channel_work
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER channel_work_position_update AFTER UPDATE ON channel_work
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER channel_work_position_delete AFTER DELETE ON channel_work
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER channel_reactions_position_insert AFTER INSERT ON channel_reactions
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER channel_reactions_position_update AFTER UPDATE ON channel_reactions
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER channel_reactions_position_delete AFTER DELETE ON channel_reactions
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
