CREATE TABLE `desktop_pairings` (
	`id` text PRIMARY KEY NOT NULL,
	`code_hash` text NOT NULL,
	`public_key` text NOT NULL,
	`name` text NOT NULL,
	`platform` text NOT NULL,
	`app_version` text NOT NULL,
	`user_id` text,
	`desktop_id` text,
	`expires_at` integer NOT NULL,
	`confirmed_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `desktop_pairings_code_hash_unique` ON `desktop_pairings` (`code_hash`);--> statement-breakpoint
CREATE INDEX `desktop_pairings_expires_idx` ON `desktop_pairings` (`expires_at`);