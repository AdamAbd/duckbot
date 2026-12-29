CREATE TABLE `app_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`app` text NOT NULL,
	`path` text NOT NULL,
	`name` text,
	`identity` text,
	`status` text,
	`composio_account_id` text,
	`sign_ins` text DEFAULT '[]' NOT NULL,
	`unused` text DEFAULT '[]' NOT NULL,
	`mcp_server_id` text,
	`connected_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `app_accounts_app_idx` ON `app_accounts` (`app`);--> statement-breakpoint
CREATE UNIQUE INDEX `app_accounts_composio_uq` ON `app_accounts` (`composio_account_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `app_accounts_mcp_uq` ON `app_accounts` (`mcp_server_id`);--> statement-breakpoint
INSERT OR IGNORE INTO `app_accounts` (`id`, `app`, `path`, `status`, `composio_account_id`, `connected_at`, `created_at`, `updated_at`)
SELECT 'acc_' || lower(hex(randomblob(16))), `toolkit`, 'composio',
	CASE WHEN `connected_account_id` IS NULL AND `status` = 'connected' THEN 'needs-sign-in' ELSE `status` END,
	`connected_account_id`, `connected_at`, coalesce(`connected_at`, `updated_at`), `updated_at`
FROM `apps`;
