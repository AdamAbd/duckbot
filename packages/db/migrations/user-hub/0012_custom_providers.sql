CREATE TABLE `custom_providers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`base_url` text NOT NULL,
	`key_name` text NOT NULL,
	`models` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
