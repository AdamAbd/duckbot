CREATE TABLE `admin_health` (
	`service` text PRIMARY KEY NOT NULL,
	`measured_at` integer NOT NULL,
	`duration` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `admin_runs` ADD `reason` text;