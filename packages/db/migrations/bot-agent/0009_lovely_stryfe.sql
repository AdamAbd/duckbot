CREATE TABLE `reactions` (
	`message_id` text NOT NULL,
	`author` text NOT NULL,
	`emoji` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`message_id`, `author`)
);
