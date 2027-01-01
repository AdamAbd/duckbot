CREATE TABLE chat_position (position INTEGER NOT NULL);
--> statement-breakpoint
INSERT INTO chat_position VALUES (0);
--> statement-breakpoint
CREATE TRIGGER channel_state_position_insert AFTER INSERT ON channel_state
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER channel_state_position_update AFTER UPDATE ON channel_state
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER channel_state_position_delete AFTER DELETE ON channel_state
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER channel_posts_position_insert AFTER INSERT ON channel_posts
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER channel_posts_position_update AFTER UPDATE ON channel_posts
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER channel_posts_position_delete AFTER DELETE ON channel_posts
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER channel_threads_position_insert AFTER INSERT ON channel_threads
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER channel_threads_position_update AFTER UPDATE ON channel_threads
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER channel_threads_position_delete AFTER DELETE ON channel_threads
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER channel_work_position_insert AFTER INSERT ON channel_work
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER channel_work_position_update AFTER UPDATE ON channel_work
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER channel_work_position_delete AFTER DELETE ON channel_work
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER channel_reactions_position_insert AFTER INSERT ON channel_reactions
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER channel_reactions_position_update AFTER UPDATE ON channel_reactions
BEGIN UPDATE chat_position SET position = position + 1; END;
--> statement-breakpoint
CREATE TRIGGER channel_reactions_position_delete AFTER DELETE ON channel_reactions
BEGIN UPDATE chat_position SET position = position + 1; END;
