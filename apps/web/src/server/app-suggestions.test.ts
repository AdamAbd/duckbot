import type { AppCatalogItem, AppConnection, McpServerInfo } from "@duckbot/domain";
import { expect, it } from "vite-plus/test";
import { appSuggestions } from "./app-suggestions";

const catalog = ["gmail", "notion", "slack"].map((toolkit) => ({ toolkit, name: toolkit })) as AppCatalogItem[];
const composio = (toolkit: string, status = "connected") => ({ toolkit, status }) as AppConnection;
const mcp = (app: string | null, status = "connected") => ({ id: `mcp_${app}`, app, status }) as McpServerInfo;
const list = (connections: AppConnection[], servers: McpServerInfo[], off: string[] = []) =>
  appSuggestions({ catalog, connections, servers }, { disabledApps: off, disabledMcpServers: off }).map((s) => [
    s.id,
    s.available,
  ]);

it("offers an App that connects through MCP, first in the list", () => {
  expect(list([], [mcp("notion"), mcp(null)])).toEqual([
    ["notion", true],
    ["gmail", false],
    ["slack", false],
  ]);
  expect(list([composio("gmail", "needs-sign-in")], [mcp("notion", "needs-sign-in")])).toEqual(
    catalog.map((a) => [a.toolkit, false]),
  );
});

it("hides an App only when each of its connections is off for the Bot", () => {
  const both = [[composio("notion")], [mcp("notion")]] as const;
  const notion = (off: string[]) => list([...both[0]], [...both[1]], off).find(([id]) => id === "notion");
  expect(notion(["notion"])).toEqual(["notion", true]);
  expect(notion(["mcp_notion"])).toEqual(["notion", true]);
  expect(notion(["notion", "mcp_notion"])).toBeUndefined();
});
