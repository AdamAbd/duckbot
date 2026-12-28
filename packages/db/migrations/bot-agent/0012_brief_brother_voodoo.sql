CREATE TABLE `pictures` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`answer_id` text NOT NULL,
	`tool_call_id` text NOT NULL,
	`position` integer NOT NULL,
	`owner_id` text NOT NULL,
	`state` text NOT NULL,
	`attempt` integer NOT NULL,
	`prompt` text NOT NULL,
	`source_file_id` text,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`vendor` text,
	`file` text,
	`message` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pictures_answer_idx` ON `pictures` (`answer_id`,`position`);--> statement-breakpoint
CREATE INDEX `pictures_run_idx` ON `pictures` (`run_id`);--> statement-breakpoint
CREATE INDEX `pictures_state_idx` ON `pictures` (`state`);