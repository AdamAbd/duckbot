CREATE TABLE `group_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`seq` integer NOT NULL,
	`author_kind` text NOT NULL,
	`bot_id` text,
	`text` text NOT NULL,
	`kind` text NOT NULL,
	`cards` text NOT NULL,
	`chips` text NOT NULL,
	`run_id` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `group_messages_seq_idx` ON `group_messages` (`seq`);--> statement-breakpoint
CREATE TABLE `group_queue` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`bot_id` text NOT NULL,
	`purpose` text NOT NULL,
	`chain` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `group_state` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `group_work` (
	`run_id` text PRIMARY KEY NOT NULL,
	`bot_id` text NOT NULL,
	`status` text NOT NULL,
	`step` text,
	`purpose` text NOT NULL,
	`chain` integer NOT NULL,
	`message_id` text,
	`started_at` integer NOT NULL
);
