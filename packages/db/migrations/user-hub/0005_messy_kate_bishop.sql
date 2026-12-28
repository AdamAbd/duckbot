ALTER TABLE `external_secrets` ADD `source` text;--> statement-breakpoint
ALTER TABLE `external_secrets` ADD `last_used_on` text;--> statement-breakpoint
ALTER TABLE `secrets` ADD `last_used_on` text;