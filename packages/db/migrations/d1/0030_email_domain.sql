ALTER TABLE `email_settings` ADD `email_domain` text;
--> statement-breakpoint
CREATE UNIQUE INDEX `email_settings_domain_uq` ON `email_settings` (`email_domain`);
