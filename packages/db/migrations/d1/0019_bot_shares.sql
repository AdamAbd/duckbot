CREATE TABLE `bot_shares` (
	`id` text PRIMARY KEY NOT NULL,
	`bot_id` text NOT NULL,
	`snapshot` text NOT NULL,
	`copies` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`bot_id`) REFERENCES `bots`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bot_shares_bot_id_unique` ON `bot_shares` (`bot_id`);