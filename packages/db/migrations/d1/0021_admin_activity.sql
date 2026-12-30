CREATE TABLE `admin_activity` (
	`user_id` text NOT NULL,
	`date` text NOT NULL,
	PRIMARY KEY(`user_id`, `date`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `admin_activity_date` ON `admin_activity` (`date`);--> statement-breakpoint
CREATE TABLE `admin_runs` (
	`user_id` text NOT NULL,
	`digest` text NOT NULL,
	`date` text NOT NULL,
	`failed` integer NOT NULL,
	PRIMARY KEY(`user_id`, `digest`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `admin_runs_date` ON `admin_runs` (`date`);