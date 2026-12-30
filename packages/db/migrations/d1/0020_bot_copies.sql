ALTER TABLE `bots` ADD `copy_of` text;--> statement-breakpoint
CREATE UNIQUE INDEX `bots_user_copy_uq` ON `bots` (`user_id`,`copy_of`);