ALTER TABLE `group_messages` ADD `idempotency_key` text;--> statement-breakpoint
CREATE UNIQUE INDEX `group_messages_idempotency_idx` ON `group_messages` (`idempotency_key`);