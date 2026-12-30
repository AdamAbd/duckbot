CREATE TABLE `skill_catalog` (
	`id` text PRIMARY KEY NOT NULL,
	`repo` text NOT NULL,
	`path` text NOT NULL,
	`commit_sha` text NOT NULL,
	`status` text NOT NULL,
	`revision` integer NOT NULL,
	`metadata` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `skill_catalog_version` ON `skill_catalog` (`repo`,`path`,`commit_sha`);