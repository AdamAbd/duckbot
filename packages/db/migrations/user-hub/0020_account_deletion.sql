CREATE TABLE `account_deletion` (
	`id` text PRIMARY KEY NOT NULL,
	`step` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`schedule_id` text,
	`started_at` integer NOT NULL,
	`delete_at` integer NOT NULL,
	`emailed_at` integer
);
