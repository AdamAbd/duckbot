ALTER TABLE `computers` ADD `disabled_agents` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `desktops` ADD `disabled_agents` text DEFAULT '{}' NOT NULL;