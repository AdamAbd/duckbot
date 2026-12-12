CREATE TABLE `app_tool_classes` (
	`slug` text PRIMARY KEY NOT NULL,
	`toolkit` text NOT NULL,
	`action_class` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `turn_chunks` (
	`run_id` text NOT NULL,
	`seq` integer NOT NULL,
	`chunk` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `turn_chunks_run_seq_uq` ON `turn_chunks` (`run_id`,`seq`);--> statement-breakpoint
CREATE TABLE `turns` (
	`run_id` text PRIMARY KEY NOT NULL,
	`thread_id` text NOT NULL,
	`origin` text NOT NULL,
	`status` text NOT NULL,
	`step` text,
	`failed_steps` integer DEFAULT 0 NOT NULL,
	`assistant_message_id` text,
	`parent_run_id` text,
	`origin_connection_id` text,
	`started_at` integer NOT NULL,
	`ended_at` integer
);
--> statement-breakpoint
CREATE INDEX `turns_thread_idx` ON `turns` (`thread_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `turns_status_idx` ON `turns` (`status`);--> statement-breakpoint
CREATE TABLE `work_steps` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`seq` integer NOT NULL,
	`kind` text NOT NULL,
	`label` text NOT NULL,
	`status` text NOT NULL,
	`tool_call_id` text,
	`tool_name` text,
	`action_class` text,
	`input` text,
	`output` text,
	`error_code` text,
	`approval_id` text,
	`started_at` integer NOT NULL,
	`ended_at` integer
);
--> statement-breakpoint
CREATE INDEX `work_steps_run_idx` ON `work_steps` (`run_id`,`seq`);--> statement-breakpoint
ALTER TABLE `approvals` ADD `tool_call_id` text;--> statement-breakpoint
ALTER TABLE `approvals` ADD `background` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `approvals` ADD `continued_at` integer;--> statement-breakpoint
ALTER TABLE `messages` ADD `delivery` text DEFAULT 'sent' NOT NULL;