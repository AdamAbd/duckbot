CREATE TABLE `admin_bot_counts` (
	`user_id` text NOT NULL,
	`catalog_id` text NOT NULL,
	`added` text NOT NULL,
	`used` text,
	`removed` text,
	PRIMARY KEY(`user_id`, `catalog_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `admin_bot_added` ON `admin_bot_counts` (`added`,`catalog_id`);--> statement-breakpoint
ALTER TABLE `ready_bots` ADD `off` integer DEFAULT false NOT NULL;
--> statement-breakpoint
CREATE VIEW live_ready_bots AS
 SELECT b.id,b.version,b.publication FROM ready_bots b
 WHERE b.publication IS NOT NULL
 AND b.version=(SELECT max(version) FROM ready_bots WHERE id=b.id AND publication IS NOT NULL)
 AND (SELECT off FROM ready_bots WHERE id=b.id ORDER BY version DESC LIMIT 1)=0;
--> statement-breakpoint
-- A ready-made source is ready:<catalog UUID>:<previous copy ID or empty>.
INSERT INTO admin_bot_counts(user_id,catalog_id,added,used)
 SELECT user_id,substr(copy_of,7,36),date(min(created_at)/1000,'unixepoch'),date(max(last_message_at)/1000,'unixepoch')
 FROM bots WHERE copy_of GLOB 'ready:*' GROUP BY user_id,substr(copy_of,7,36);
--> statement-breakpoint
CREATE TRIGGER ready_bot_add AFTER INSERT ON bots WHEN NEW.copy_of GLOB 'ready:*'
BEGIN
 INSERT OR IGNORE INTO admin_bot_counts(user_id,catalog_id,added)
 VALUES(NEW.user_id,substr(NEW.copy_of,7,36),date('now'));
END;
--> statement-breakpoint
CREATE TRIGGER ready_bot_use AFTER UPDATE OF last_message_at ON bots
 WHEN NEW.copy_of GLOB 'ready:*' AND NEW.last_message_at IS NOT NULL AND NEW.last_message_at IS NOT OLD.last_message_at
BEGIN
 UPDATE admin_bot_counts SET used=date(NEW.last_message_at/1000,'unixepoch')
 WHERE user_id=NEW.user_id AND catalog_id=substr(NEW.copy_of,7,36)
 AND (used IS NULL OR used<date(NEW.last_message_at/1000,'unixepoch'));
END;
--> statement-breakpoint
CREATE TRIGGER ready_bot_remove AFTER DELETE ON bots WHEN OLD.copy_of GLOB 'ready:*'
BEGIN
 UPDATE admin_bot_counts SET removed=date('now')
 WHERE user_id=OLD.user_id AND catalog_id=substr(OLD.copy_of,7,36) AND removed IS NULL;
END;
