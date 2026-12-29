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
    /** The App connects with a key of the User, and never without one. Without this, it connects with a sign-in. */
    key?: McpAppKey;
  };
}

/** How the server of an App takes the key of the User. All of it is from the vendor, and nothing from a client. */
export interface McpAppKey {
  header: "authorization" | "x-api-key";
  /** Before the key in the header, for example `Bearer `. */
  scheme: string;
  /** Name of the Secret in Vault. Duck Bot adds a number when the User has a different Secret with this name. */
  secretName: string;
  /** Where the User gets the key. */
  page: string;
  /**
   * For a server that also lists its tools with a wrong key. One small read shows if the key works: a wrong key
   * gives a tool error with the text `refused`. Without this, the server answers a wrong key with a 401.
   */
  check?: { tool: string; arguments: Record<string, unknown>; refused: RegExp };
  /** Text of a tool error that means a limit of this vendor. HTTP 429 and common words need no entry. */
  limit?: RegExp;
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
      // The source of the server passes the key to the Exa API only in a tool call (`formatToolError`).
      key: {
        header: "x-api-key",
        scheme: "",
        secretName: "EXA_API_KEY",
        page: "https://dashboard.exa.ai/api-keys",
        check: {
          tool: "web_fetch_exa",
          arguments: { urls: ["https://example.com"], maxCharacters: 100 },
          refused: /^\w+ error \(401\)/,
        },
        limit: /^\w+ error \(429\)/,
      },
      scope: [
        { actionClass: "read", text: "Search the web and read public pages" },
        { actionClass: "spend", text: "Run an Exa Agent, which Exa bills to your account" },
      ],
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
      // The source of the server tests a key only in a tool call (`evaluateMcpAuthentication`).
      key: {
        header: "authorization",
        scheme: "Bearer ",
        secretName: "CONTEXT7_API_KEY",
        page: "https://context7.com/dashboard",
        check: {
          tool: "resolve-library-id",
          arguments: { libraryName: "React", query: "React documentation" },
          refused: /^Invalid API key\b/,
        },
      },
      scope: [{ actionClass: "read", text: "Find a library and read its docs" }],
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
      // The source of the server answers a wrong token with a 401 (`validateAuthAndTrackMetrics`).
      key: {
        header: "authorization",
        scheme: "Bearer ",
        secretName: "HUGGINGFACE_TOKEN",
        page: "https://huggingface.co/settings/tokens",
      },
      scope: [
        { actionClass: "read", text: "Find and read models, datasets, Spaces and papers" },
        { actionClass: "write", text: "Create repositories and files, if your key and your settings there permit it" },
        { actionClass: "execute", text: "Run jobs and sandboxes, if you turn them on there" },
      ],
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
