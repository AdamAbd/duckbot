ALTER TABLE `computers` ADD `account` text DEFAULT 'PRIMARY' NOT NULL;--> statement-breakpoint
ALTER TABLE `computers` ADD `folder` text DEFAULT 'work' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `computers_account_idx` ON `computers` (`user_id`,`account`);