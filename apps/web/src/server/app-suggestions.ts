import {
  appStateOfBot,
  isMcpServerOn,
  type AppCatalogItem,
  type AppConnection,
  type BotSettings,
  type ComposerSuggestion,
  type McpServerInfo,
} from "@duckbot/domain";
import { hasConfirmedTool } from "./mcp-app-bots";

/**
 * The Apps of the `@` picker. An App can have two connections: Composio, and the MCP server of its
 * vendor. A Bot can use it when one of them is connected and on for this Bot. The MCP server also needs a
 * confirmed tool.
 */
export function appSuggestions(
  {
    catalog,
    connections,
    servers,
  }: { catalog: AppCatalogItem[]; connections: AppConnection[]; servers: McpServerInfo[] },
  settings: Pick<BotSettings, "disabledApps" | "disabledMcpServers"> & Partial<Pick<BotSettings, "appAccountChoices">>,
): ComposerSuggestion[] {
  const { disabledApps } = settings;
  const on = new Map<string, boolean>();
  const add = (app: string, isOn: boolean) => on.set(app, on.get(app) === true || isOn);
  for (const c of connections) {
    const state = appStateOfBot(c, settings);
    if (state !== "not-connected") add(c.toolkit, state === "connected");
  }
  for (const m of servers)
    if (m.app && m.status === "connected" && hasConfirmedTool(m))
      add(m.app, isMcpServerOn({ id: m.id, onForBots: m.account?.onForBots }, settings));
  return (
    catalog
      .filter((a) => on.get(a.toolkit) ?? !disabledApps.includes(a.toolkit))
      // The catalog is longer than the answer, so the Apps that a Bot can use come first.
      .sort((a, b) => Number(on.has(b.toolkit)) - Number(on.has(a.toolkit)))
      .map((a) => ({
        kind: "app",
        id: a.toolkit,
        label: a.name,
        description: a.description,
        available: on.has(a.toolkit),
      }))
  );
}
