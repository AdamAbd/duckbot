ALTER TABLE `push_subscriptions` ADD `enabled` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `push_subscriptions` ADD `blocked` integer DEFAULT false NOT NULL;