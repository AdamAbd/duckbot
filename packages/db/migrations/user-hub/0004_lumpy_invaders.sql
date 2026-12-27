CREATE TABLE `bot_deletions` (
	`bot_id` text PRIMARY KEY NOT NULL,
	`step` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`schedule_id` text,
	`started_at` integer NOT NULL
);
