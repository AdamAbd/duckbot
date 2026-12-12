CREATE TABLE `activity_log` (
	`id` text PRIMARY KEY NOT NULL,
	`day` text NOT NULL,
	`kind` text NOT NULL,
	`summary` text NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `activity_day_idx` ON `activity_log` (`day`);--> statement-breakpoint
CREATE TABLE `approvals` (
	`id` text PRIMARY KEY NOT NULL,
	`thread_id` text,
	`run_id` text,
	`interrupt_id` text,
	`tool_name` text NOT NULL,
	`action_class` text NOT NULL,
	`summary` text NOT NULL,
	`input` text NOT NULL,
	`input_hash` text NOT NULL,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`resolved_at` integer,
	`consumed_at` integer
);
--> statement-breakpoint
CREATE INDEX `approvals_status_idx` ON `approvals` (`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `approvals_interrupt_uq` ON `approvals` (`interrupt_id`);--> statement-breakpoint
CREATE TABLE `long_term_memory` (
	`id` text PRIMARY KEY NOT NULL,
	`content` text NOT NULL,
	`source` text NOT NULL,
	`shared` integer DEFAULT false NOT NULL,
	`vector_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `memory_changelog` (
	`id` text PRIMARY KEY NOT NULL,
	`layer` text NOT NULL,
	`op` text NOT NULL,
	`target_id` text NOT NULL,
	`before` text,
	`after` text,
	`reason` text NOT NULL,
	`source` text NOT NULL,
	`created_at` integer NOT NULL,
	`undone_at` integer
);
--> statement-breakpoint
CREATE TABLE `messages` (
	`id` text PRIMARY KEY NOT NULL,
	`thread_id` text NOT NULL,
	`role` text NOT NULL,
	`parts` text NOT NULL,
	`kind` text DEFAULT 'normal' NOT NULL,
	`run_id` text,
	`seq` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `messages_thread_seq_idx` ON `messages` (`thread_id`,`seq`);--> statement-breakpoint
CREATE TABLE `missed_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`routine_id` text NOT NULL,
	`scheduled_for` integer NOT NULL,
	`reason` text NOT NULL,
	`resolution` text DEFAULT 'pending' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `profile_entries` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `profile_proposals` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`proposed_value` text,
	`current_value` text,
	`reason` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`resolved_at` integer
);
--> statement-breakpoint
CREATE TABLE `reported_items` (
	`key` text PRIMARY KEY NOT NULL,
	`reported_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `routines` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`prompt` text NOT NULL,
	`schedule` text NOT NULL,
	`timezone` text NOT NULL,
	`catch_up` text DEFAULT 'run-once' NOT NULL,
	`execution` text DEFAULT 'cloud' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`watch` text,
	`schedule_id` text,
	`next_run_at` integer,
	`last_run_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `runs` (
	`id` text PRIMARY KEY NOT NULL,
	`origin` text NOT NULL,
	`routine_id` text,
	`trigger_id` text,
	`status` text NOT NULL,
	`execution` text DEFAULT 'cloud' NOT NULL,
	`local_day` text NOT NULL,
	`failed_steps` integer DEFAULT 0 NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer
);
--> statement-breakpoint
CREATE INDEX `runs_local_day_idx` ON `runs` (`local_day`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`origin` text NOT NULL,
	`depends_on` text NOT NULL,
	`labels` text NOT NULL,
	`lease` text,
	`link` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `tasks_status_idx` ON `tasks` (`status`);--> statement-breakpoint
CREATE TABLE `threads` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `triggers` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`app` text NOT NULL,
	`event` text NOT NULL,
	`prompt` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`debounce_ms` integer DEFAULT 60000 NOT NULL,
	`last_fired_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `usage_daily` (
	`day` text NOT NULL,
	`vendor` text NOT NULL,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`runs` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `usage_day_vendor_uq` ON `usage_daily` (`day`,`vendor`);