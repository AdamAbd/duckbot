CREATE TABLE `channel_reactions` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`message_id` text NOT NULL,
	`author` text NOT NULL,
	`emoji` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `channel_reactions_author_idx` ON `channel_reactions` (`message_id`,`author`);--> statement-breakpoint
ALTER TABLE `channel_posts` ADD `quote` text;--> statement-breakpoint
ALTER TABLE `channel_posts` ADD `has_steps` integer DEFAULT false NOT NULL;