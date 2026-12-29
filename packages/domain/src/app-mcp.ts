import type { CatalogApp } from "./app-catalog";
import type { ActionClass } from "./policy";

/**
 * Apps that connect through the official MCP server of their vendor, without a Composio Key (ADR 0015).
 *
 * This file is written by hand. An entry replaces the entry of the same App in the Composio list, and
 * an App that is not in that list comes after it. A new server needs only a new entry here and its name in
 * the test, after it passed the test. ADR 0015 has the result of each test and the steps (#229). No Google App.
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
    /** The server gives its tools without a sign-in. When it asks for one later, the App does not connect. */
    noSignIn?: true;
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
  {
    toolkit: "exa",
    name: "Exa",
    category: "data",
    description: "Search the web and read pages",
    mcp: {
      url: "https://mcp.exa.ai/mcp",
      developer: "Exa",
      website: "exa.ai",
      docs: "https://exa.ai/docs/get-started/exa-mcp",
      checkedOn: "2026-12-29",
      noSignIn: true,
      scope: [{ actionClass: "read", text: "Search the web and read public pages" }],
    },
  },
  {
    toolkit: "context7",
    name: "Context7",
    category: "developer",
    description: "Find current docs and code examples of a library",
    mcp: {
      url: "https://mcp.context7.com/mcp",
      developer: "Upstash",
      website: "context7.com",
      docs: "https://context7.com/docs/resources/all-clients",
      checkedOn: "2026-12-29",
      noSignIn: true,
      scope: [{ actionClass: "read", text: "Find a library and read its public docs" }],
    },
  },
  {
    toolkit: "deepwiki",
    name: "DeepWiki",
    category: "developer",
    description: "Ask questions about a public GitHub repository",
    mcp: {
      url: "https://mcp.deepwiki.com/mcp",
      developer: "Cognition",
      website: "deepwiki.com",
      docs: "https://docs.devin.ai/work-with-devin/deepwiki-mcp",
      checkedOn: "2026-12-29",
      noSignIn: true,
      scope: [{ actionClass: "read", text: "Read the wiki of a public repository and ask about its code" }],
    },
  },
  {
    toolkit: "huggingface",
    name: "Hugging Face",
    category: "developer",
    description: "Find public models, datasets and papers",
    mcp: {
      url: "https://huggingface.co/mcp",
      developer: "Hugging Face",
      website: "huggingface.co",
      docs: "https://huggingface.co/docs/hub/agents-mcp",
      checkedOn: "2026-12-29",
      noSignIn: true,
      scope: [{ actionClass: "read", text: "Find and read public models, datasets, Spaces and papers" }],
    },
  },
];

/**
 * Where the User makes an OAuth client for a vendor without automatic registration, by the origin of its
 * MCP server. The page of Duck Bot links only to these addresses, never to one that a server sends.
 */
const CLIENT_PAGES: Readonly<Record<string, string>> = {
  "https://api.githubcopilot.com": "https://github.com/settings/applications/new",
  "https://mcp.slack.com": "https://api.slack.com/apps",
  "https://mcp.asana.com": "https://app.asana.com/0/my-apps",
  "https://mcp.hubspot.com":
    "https://developers.hubspot.com/docs/apps/developer-platform/build-apps/integrate-with-the-remote-hubspot-mcp-server",
  "https://mcp.box.com": "https://developer.box.com/guides/box-mcp/setup",
};

export function mcpClientPage(serverUrl: string): string | null {
  const { origin } = new URL(serverUrl);
  return Object.hasOwn(CLIENT_PAGES, origin) ? CLIENT_PAGES[origin]! : null;
}
