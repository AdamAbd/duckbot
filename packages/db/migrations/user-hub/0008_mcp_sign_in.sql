CREATE TABLE `mcp_sign_ins` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`status` text NOT NULL,
	`sealed` text,
	`problem` text,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `mcp_servers` ADD `oauth` text;--> statement-breakpoint
ALTER TABLE `mcp_servers` ADD `oauth_expires_at` integer;