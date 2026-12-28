CREATE TABLE `group_reactions` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`message_id` text NOT NULL,
	`author` text NOT NULL,
	`emoji` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `group_reactions_author_idx` ON `group_reactions` (`message_id`,`author`);--> statement-breakpoint
ALTER TABLE `group_messages` ADD `quote` text;--> statement-breakpoint
ALTER TABLE `group_messages` ADD `has_steps` integer DEFAULT false NOT NULL;