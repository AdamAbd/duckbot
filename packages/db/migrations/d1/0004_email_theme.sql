CREATE TABLE `email_messages` (
	`user_id` text NOT NULL,
	`message_id` text NOT NULL,
	`email_thread_id` text NOT NULL,
	`direction` text NOT NULL,
	`references` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	PRIMARY KEY(`user_id`, `message_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`email_thread_id`) REFERENCES `email_threads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `email_messages_thread_idx` ON `email_messages` (`email_thread_id`);--> statement-breakpoint
CREATE TABLE `email_settings` (
	`user_id` text PRIMARY KEY NOT NULL,
	`handle` text NOT NULL,
	`allowed_senders` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `email_settings_handle_uq` ON `email_settings` (`handle`);--> statement-breakpoint
CREATE TABLE `email_threads` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`bot_id` text NOT NULL,
	`thread_id` text NOT NULL,
	`subject` text NOT NULL,
	`counterpart` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bot_id`) REFERENCES `bots`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `email_threads_user_bot_idx` ON `email_threads` (`user_id`,`bot_id`);--> statement-breakpoint
ALTER TABLE `user` ADD `theme` text DEFAULT 'system' NOT NULL;