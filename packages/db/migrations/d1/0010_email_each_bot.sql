-- `NULL`: an email from before this migration was handled or failed for good. It must never start work.
-- No table points to `email_messages`, so the copy needs no change of `foreign_keys`.
CREATE TABLE `__new_email_messages` (
	`user_id` text NOT NULL,
	`message_id` text NOT NULL,
	`email_thread_id` text NOT NULL,
	`direction` text NOT NULL,
	`references` text NOT NULL,
	`run_id` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	PRIMARY KEY(`user_id`, `message_id`, `email_thread_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`email_thread_id`) REFERENCES `email_threads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_email_messages`("user_id", "message_id", "email_thread_id", "direction", "references", "run_id", "created_at") SELECT "user_id", "message_id", "email_thread_id", "direction", "references", NULL, "created_at" FROM `email_messages`;--> statement-breakpoint
DROP TABLE `email_messages`;--> statement-breakpoint
ALTER TABLE `__new_email_messages` RENAME TO `email_messages`;--> statement-breakpoint
CREATE INDEX `email_messages_thread_idx` ON `email_messages` (`email_thread_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `email_messages_no_run_uq` ON `email_messages` (`user_id`,`message_id`) WHERE run_id IS NULL AND direction = 'in';