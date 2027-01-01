CREATE TABLE chat_position (position INTEGER NOT NULL);
--> statement-breakpoint
CREATE TRIGGER messages_position_insert AFTER INSERT ON messages
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER messages_position_update AFTER UPDATE ON messages
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER messages_position_delete AFTER DELETE ON messages
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER turns_position_insert AFTER INSERT ON turns
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER turns_position_update AFTER UPDATE ON turns
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER turns_position_delete AFTER DELETE ON turns
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER work_steps_position_insert AFTER INSERT ON work_steps
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER work_steps_position_update AFTER UPDATE ON work_steps
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER work_steps_position_delete AFTER DELETE ON work_steps
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER reactions_position_insert AFTER INSERT ON reactions
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER reactions_position_update AFTER UPDATE ON reactions
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER reactions_position_delete AFTER DELETE ON reactions
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER pictures_position_insert AFTER INSERT ON pictures
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER pictures_position_update AFTER UPDATE ON pictures
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
--> statement-breakpoint
CREATE TRIGGER pictures_position_delete AFTER DELETE ON pictures
BEGIN
  INSERT INTO chat_position(rowid, position) VALUES (1, 1)
  ON CONFLICT(rowid) DO UPDATE SET position = position + 1;
END;
