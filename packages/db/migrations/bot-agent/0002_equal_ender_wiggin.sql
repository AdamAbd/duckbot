CREATE TABLE `memory_vectors` (
	`id` text PRIMARY KEY NOT NULL,
	`vector` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `activity_log` ADD `detail` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `memory_changelog` ADD `run_id` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `detail` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `triggers` ADD `title` text DEFAULT '' NOT NULL;