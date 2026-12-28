ALTER TABLE `user` ADD `send_with` text DEFAULT 'enter' NOT NULL;--> statement-breakpoint
ALTER TABLE `user` ADD `advanced_mode` integer DEFAULT false;--> statement-breakpoint
-- Each Bot of an earlier User can have the old value. Null tells the Worker to move it (`advancedMode()`).
UPDATE `user` SET `advanced_mode` = NULL;
