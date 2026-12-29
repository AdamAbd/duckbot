import { z } from "zod";
import { APPS, APP_ORDER } from "./app-catalog.gen";
import { MCP_APPS, type McpAppKey, type McpCatalogApp } from "./app-mcp";

/** Categories of the App catalog. An App without one shows only in the full list and in search. */
export const AppCategory = z.enum(["email", "calendar", "messages", "files", "tasks", "developer", "design", "data"]);
export type AppCategory = z.infer<typeof AppCategory>;

/** How an App connects: the MCP server of its vendor, or Composio with the BYOK Key of the User (ADR 0015). */
export const AppConnectionType = z.enum(["mcp", "composio"]);
export type AppConnectionType = z.infer<typeof AppConnectionType>;

/** One App of a catalog file (`app-catalog.gen.ts` for Composio, `app-mcp.ts` for MCP). */
export interface CatalogApp {
  /** Catalog ID. For an App that Composio has, it is the Composio toolkit slug, for example `gmail`. */
  toolkit: string;
  name: string;
  category: AppCategory | null;
  description: string;
}

/**
 * Order of the Apps in the file. `usage`: Composio sorted them by usage. `composio`: the order in which
 * Composio lists them, which it does not explain. Only `usage` permits the title `Most used`.
 */
export type AppOrder = "usage" | "composio";

export { mcpClientPage, type McpAppKey } from "./app-mcp";

const mcpApps = new Map(MCP_APPS.map((app) => [app.toolkit, app]));

/** The entry of an App that connects through the MCP server of its vendor. */
export function mcpApp(toolkit: string): McpCatalogApp | undefined {
  return mcpApps.get(toolkit);
}

/** How an App takes the key of the User. Undefined: the App uses a sign-in, or it is a custom server. */
export const mcpAppKey = (toolkit: string | null): McpAppKey | undefined =>
  toolkit === null ? undefined : mcpApps.get(toolkit)?.mcp.key;

/** Composio has this App. An App with an MCP server can be in both. */
export const inComposio = (toolkit: string): boolean => APPS.some((app) => app.toolkit === toolkit);

export const appConnectionType = (toolkit: string): AppConnectionType => (mcpApps.has(toolkit) ? "mcp" : "composio");

/** Where the tools of an App come from, in the words of the User. */
export const appSource = (name: string, type: AppConnectionType): string =>
  type === "mcp" ? `${name} MCP server` : "Composio";

/** The catalog of Duck Bot. The owner updates the Composio part with `vp run web#apps:update`. */
export const APP_CATALOG: readonly CatalogApp[] = [
  ...APPS.map((app) => mcpApp(app.toolkit) ?? app),
  ...MCP_APPS.filter((app) => !inComposio(app.toolkit)),
].map(({ toolkit, name, category, description }) => ({ toolkit, name, category, description }));

/** `Start here` in the catalog, in this order. */
export const START_APPS: readonly string[] = ["notion", "gmail", "googledrive", "slack"];

const byToolkit = new Map(APP_CATALOG.map((app, index) => [app.toolkit, { app, index }]));

/** The name in the catalog, or the slug of an App that is not in it. */
export function appName(toolkit: string): string {
  return byToolkit.get(toolkit)?.app.name ?? toolkit;
}

/** Position by usage, or `null` when the file has no usage order. */
export function appUsageRank(toolkit: string, order: AppOrder = APP_ORDER): number | null {
  return order === "usage" ? (byToolkit.get(toolkit)?.index ?? null) : null;
}
