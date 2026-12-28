ALTER TABLE `mcp_servers` ADD `tool_prefix` text;--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_servers_tool_prefix_uq` ON `mcp_servers` (`tool_prefix`);