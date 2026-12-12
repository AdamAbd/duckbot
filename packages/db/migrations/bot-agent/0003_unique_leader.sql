CREATE TABLE `coding_permissions` (
	`approval_id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`request_id` text NOT NULL,
	`answered_at` integer
);
--> statement-breakpoint
CREATE TABLE `coding_run_output` (
	`run_id` text NOT NULL,
	`seq` integer NOT NULL,
	`type` text NOT NULL,
	`text` text,
	`tool` text,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `coding_run_output_run_seq_uq` ON `coding_run_output` (`run_id`,`seq`);--> statement-breakpoint
CREATE TABLE `coding_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`agent` text,
	`executor` text NOT NULL,
	`desktop_id` text,
	`computer_id` text,
	`auth_source` text,
	`mode` text NOT NULL,
	`turn_run_id` text,
	`thread_id` text,
	`routine_id` text,
	`tool_call_id` text,
	`title` text NOT NULL,
	`project_dir` text,
	`worktree` text,
	`branch` text,
	`commit_sha` text,
	`pull_request_url` text,
	`summary` text,
	`status` text NOT NULL,
	`exit_code` integer,
	`error_code` text,
	`budget_seconds` integer NOT NULL,
	`last_seq` integer DEFAULT 0 NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer
);
--> statement-breakpoint
CREATE INDEX `coding_runs_started_idx` ON `coding_runs` (`started_at`);--> statement-breakpoint
CREATE INDEX `coding_runs_status_idx` ON `coding_runs` (`status`);--> statement-breakpoint
ALTER TABLE `routines` ADD `coding_agent` text;