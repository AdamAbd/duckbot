CREATE TABLE `ready_bots` (
	`revision` text PRIMARY KEY NOT NULL,
	`id` text NOT NULL,
	`version` integer NOT NULL,
	`draft` text NOT NULL,
	`test` text,
	`publication` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ready_bot_version` ON `ready_bots` (`id`,`version`);
