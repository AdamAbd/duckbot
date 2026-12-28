import type { CatalogApp } from "./app-catalog";
import type { ActionClass } from "./policy";

/**
 * Apps that connect through the official MCP server of their vendor, without a Composio Key (ADR 0015).
 *
 * This file is written by hand. An entry replaces the entry of the same App in the Composio list, and
 * an App that is not in that list comes after it. A new server needs only a new entry here, after its
 * test with a real account (#229).
 */
export interface McpCatalogApp extends CatalogApp {
  mcp: {
    /** The User cannot change it. */
    url: string;
    developer: string;
    website: string;
    /** The vendor page that gives `url` and `scope`. */
    docs: string;
    /** Day of the last check of `docs` and of the public sign-in data. */
    checkedOn: string;
    /** What the server can do, from `docs`. The page shows it before the sign-in, when no tool list is there. */
    scope: ReadonlyArray<{ actionClass: ActionClass; text: string }>;
  };
}

export const MCP_APPS: readonly McpCatalogApp[] = [
  {
    toolkit: "notion",
    name: "Notion",
    category: "files",
    description: "Find pages, add notes and update databases",
    mcp: {
      url: "https://mcp.notion.com/mcp",
      developer: "Notion",
      website: "notion.com",
      docs: "https://developers.notion.com/guides/mcp/get-started-with-mcp",
      checkedOn: "2026-12-29",
      scope: [
        { actionClass: "read", text: "Find and open pages, databases, comments and files" },
        { actionClass: "write", text: "Create and edit pages, databases and comments" },
        { actionClass: "destructive", text: "Delete pages, databases and comments" },
      ],
    },
  },
  {
    toolkit: "linear",
    name: "Linear",
    category: "tasks",
    description: "Create issues and check a cycle",
    mcp: {
      url: "https://mcp.linear.app/mcp",
      developer: "Linear",
      website: "linear.app",
      docs: "https://linear.app/docs/mcp",
      checkedOn: "2026-12-29",
      scope: [
        { actionClass: "read", text: "Find issues, projects and comments" },
        { actionClass: "write", text: "Create and update issues, projects and comments" },
      ],
    },
  },
];
