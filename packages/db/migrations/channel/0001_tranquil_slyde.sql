ALTER TABLE `channel_posts` ADD `idempotency_key` text;--> statement-breakpoint
CREATE UNIQUE INDEX `channel_posts_idempotency_idx` ON `channel_posts` (`idempotency_key`);