ALTER TABLE `computers` ADD `folders` text;--> statement-breakpoint
ALTER TABLE `computers` ADD `folder_revision` integer DEFAULT 0 NOT NULL;