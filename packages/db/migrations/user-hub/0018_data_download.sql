CREATE TABLE `data_download_entries` (
	`download_id` text NOT NULL,
	`seq` integer NOT NULL,
	`path` text NOT NULL,
	`crc` integer NOT NULL,
	`size` integer NOT NULL,
	`records` integer,
	`first_piece` integer NOT NULL,
	`pieces` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `data_download_entries_uq` ON `data_download_entries` (`download_id`,`seq`);--> statement-breakpoint
CREATE TABLE `data_download_parts` (
	`download_id` text NOT NULL,
	`part` integer NOT NULL,
	`etag` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `data_download_parts_uq` ON `data_download_parts` (`download_id`,`part`);--> statement-breakpoint
CREATE TABLE `data_downloads` (
	`id` text PRIMARY KEY NOT NULL,
	`status` text NOT NULL,
	`plan` text,
	`position` text NOT NULL,
	`upload_id` text,
	`size` integer,
	`has_objects` integer DEFAULT true NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`schedule_id` text,
	`created_at` integer NOT NULL,
	`expires_at` integer
);
