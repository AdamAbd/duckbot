ALTER TABLE `desk_items` ADD `meta` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `desk_items` ADD `dismissed_at` integer;--> statement-breakpoint
ALTER TABLE `desk_items` ADD `notified_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `push_endpoint_uq` ON `push_subscriptions` (`endpoint`);