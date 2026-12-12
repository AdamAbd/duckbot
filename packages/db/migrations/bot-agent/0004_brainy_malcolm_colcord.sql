CREATE TABLE `delegated_approvals` (
	`approval_id` text PRIMARY KEY NOT NULL,
	`delegation_id` text NOT NULL,
	`peer_bot_id` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `delegations` (
	`id` text PRIMARY KEY NOT NULL,
	`direction` text NOT NULL,
	`kind` text NOT NULL,
	`peer_bot_id` text NOT NULL,
	`peer_name` text NOT NULL,
	`task` text NOT NULL,
	`hop` integer NOT NULL,
	`chain` text NOT NULL,
	`status` text NOT NULL,
	`refusal` text,
	`thread_id` text NOT NULL,
	`trace_run_id` text NOT NULL,
	`remote_run_id` text,
	`source_run_id` text,
	`created_at` integer NOT NULL,
	`ended_at` integer
);
--> statement-breakpoint
CREATE INDEX `delegations_source_idx` ON `delegations` (`source_run_id`);--> statement-breakpoint
CREATE INDEX `delegations_trace_idx` ON `delegations` (`trace_run_id`);--> statement-breakpoint
CREATE TABLE `surface_runs` (
	`root_run_id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`target_id` text NOT NULL,
	`meta` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `routines` ADD `target_channel_id` text;--> statement-breakpoint
ALTER TABLE `turns` ADD `actor` text;