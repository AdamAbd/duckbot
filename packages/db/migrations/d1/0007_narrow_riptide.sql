CREATE TABLE `open_approvals` (
	`approval_id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`bot_id` text NOT NULL,
	`shown_in` text,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bot_id`) REFERENCES `bots`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `open_approvals_user_idx` ON `open_approvals` (`user_id`);--> statement-breakpoint
CREATE INDEX `open_approvals_bot_idx` ON `open_approvals` (`bot_id`);--> statement-breakpoint
ALTER TABLE `bots` ADD `last_message_text` text;--> statement-breakpoint
ALTER TABLE `bots` ADD `last_message_at` integer;--> statement-breakpoint
ALTER TABLE `bots` ADD `unread_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `bots` ADD `read_at` integer;--> statement-breakpoint
ALTER TABLE `channels` ADD `last_message_text` text;--> statement-breakpoint
ALTER TABLE `channels` ADD `last_message_at` integer;--> statement-breakpoint
ALTER TABLE `channels` ADD `unread_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `channels` ADD `read_at` integer;--> statement-breakpoint
ALTER TABLE `groups` ADD `last_message_text` text;--> statement-breakpoint
ALTER TABLE `groups` ADD `last_message_at` integer;--> statement-breakpoint
ALTER TABLE `groups` ADD `unread_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `groups` ADD `read_at` integer;