CREATE TABLE `channel_posts` (
	`id` text PRIMARY KEY NOT NULL,
	`thread_id` text NOT NULL,
	`seq` integer NOT NULL,
	`author_kind` text NOT NULL,
	`bot_id` text,
	`markdown` text NOT NULL,
	`attachments` text NOT NULL,
	`cards` text NOT NULL,
	`run_id` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `channel_posts_thread_idx` ON `channel_posts` (`thread_id`,`seq`);--> statement-breakpoint
CREATE TABLE `channel_state` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `channel_threads` (
	`id` text PRIMARY KEY NOT NULL,
	`opening_post_id` text NOT NULL,
	`labels` text NOT NULL,
	`bot_streak` integer DEFAULT 0 NOT NULL,
	`extra_rounds` integer DEFAULT 0 NOT NULL,
	`round_limit_reached` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `channel_threads_created_idx` ON `channel_threads` (`created_at`);--> statement-breakpoint
CREATE TABLE `channel_work` (
	`run_id` text PRIMARY KEY NOT NULL,
	`bot_id` text NOT NULL,
	`thread_id` text NOT NULL,
	`status` text NOT NULL,
	`step` text,
	`chain` integer NOT NULL,
	`post_id` text,
	`started_at` integer NOT NULL
);
