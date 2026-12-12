CREATE TABLE `coding_agent_usage` (
	`desktop_id` text NOT NULL,
	`agent` text NOT NULL,
	`five_hour_percent` integer,
	`seven_day_percent` integer,
	`five_hour_resets_at` integer,
	`seven_day_resets_at` integer,
	`checked_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `coding_agent_usage_uq` ON `coding_agent_usage` (`desktop_id`,`agent`);--> statement-breakpoint
CREATE TABLE `desk_items` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`bot_id` text NOT NULL,
	`ref_id` text NOT NULL,
	`title` text NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`state` text DEFAULT 'open' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `desk_state_idx` ON `desk_items` (`state`);--> statement-breakpoint
CREATE UNIQUE INDEX `desk_type_ref_uq` ON `desk_items` (`type`,`ref_id`);--> statement-breakpoint
CREATE TABLE `push_subscriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`surface` text NOT NULL,
	`endpoint` text NOT NULL,
	`keys` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `secret_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`bot_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`vendor` text,
	`binding` text NOT NULL,
	`purpose` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`resolved_at` integer
);
--> statement-breakpoint
CREATE TABLE `secrets` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`vendor` text,
	`binding` text NOT NULL,
	`hint` text NOT NULL,
	`ciphertext` text NOT NULL,
	`iv` text NOT NULL,
	`wrapped_key` text NOT NULL,
	`wrap_iv` text NOT NULL,
	`key_version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `secrets_name_uq` ON `secrets` (`name`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL
);
