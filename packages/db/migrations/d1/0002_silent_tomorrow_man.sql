CREATE TABLE `reports` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`bot_id` text NOT NULL,
	`title` text NOT NULL,
	`token_hash` text NOT NULL,
	`r2_key` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`revoked_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reports_token_hash_unique` ON `reports` (`token_hash`);--> statement-breakpoint
CREATE INDEX `reports_user_idx` ON `reports` (`user_id`);--> statement-breakpoint
ALTER TABLE `bots` ADD `character` text DEFAULT 'chief-of-staff' NOT NULL;--> statement-breakpoint
ALTER TABLE `channel_members` ADD `subscriptions` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `channels` ADD `description` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `channels` ADD `archived_at` integer;--> statement-breakpoint
ALTER TABLE `groups` ADD `archived_at` integer;