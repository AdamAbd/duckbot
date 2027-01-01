CREATE TABLE chat_position (position INTEGER NOT NULL);
--> statement-breakpoint
INSERT INTO chat_position VALUES (0);
--> statement-breakpoint
CREATE TRIGGER group_state_position_insert AFTER INSERT ON group_state
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER group_state_position_update AFTER UPDATE ON group_state
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER group_state_position_delete AFTER DELETE ON group_state
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER group_messages_position_insert AFTER INSERT ON group_messages
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER group_messages_position_update AFTER UPDATE ON group_messages
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER group_messages_position_delete AFTER DELETE ON group_messages
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER group_work_position_insert AFTER INSERT ON group_work
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER group_work_position_update AFTER UPDATE ON group_work
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER group_work_position_delete AFTER DELETE ON group_work
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER group_queue_position_insert AFTER INSERT ON group_queue
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER group_queue_position_update AFTER UPDATE ON group_queue
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER group_queue_position_delete AFTER DELETE ON group_queue
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER group_reactions_position_insert AFTER INSERT ON group_reactions
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER group_reactions_position_update AFTER UPDATE ON group_reactions
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER group_reactions_position_delete AFTER DELETE ON group_reactions
BEGIN UPDATE chat_position SET position = position + 1; END;
