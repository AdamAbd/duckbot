CREATE TABLE `shared_memories` (
	`id` text PRIMARY KEY NOT NULL,
	`bot_id` text NOT NULL,
	`memory_id` text NOT NULL,
	`content` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `shared_profile` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_by_bot_id` text NOT NULL,
	`updated_at` integer NOT NULL
);
