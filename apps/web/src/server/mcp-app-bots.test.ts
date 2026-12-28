import type { McpServerInfo } from "@duckbot/domain";
import { expect, it, vi } from "vite-plus/test";

const bot = (disabledApps: string[], disabledMcpServers: string[] = []) => ({
  getSettings: async () => ({ disabledApps, disabledMcpServers }),
  updateSettings: vi.fn(async (_change: object) => {}),
});
const bots = [bot(["notion"], ["mcp_0"]), bot([]), bot(["notion"], ["mcp_1"])];
vi.mock("#/server/bots", () => ({
  forEachBot: (_user: string, fn: (stub: unknown) => Promise<void>) => Promise.all(bots.map(fn)),
}));
const { keepAppOff } = await import("./mcp-app-bots");

it("keeps an App off for each Bot where the User turned it off", async () => {
  await keepAppOff("user_1", { id: "mcp_1", app: "notion" } as McpServerInfo);
  expect(bots[0]!.updateSettings).toHaveBeenCalledExactlyOnceWith({ disabledMcpServers: ["mcp_0", "mcp_1"] });
  expect(bots[1]!.updateSettings).not.toHaveBeenCalled();
  expect(bots[2]!.updateSettings).not.toHaveBeenCalled();
});

it("changes nothing for a custom MCP server", async () => {
  bots[0]!.updateSettings.mockClear();
  await keepAppOff("user_1", { id: "mcp_2", app: null } as McpServerInfo);
  expect(bots[0]!.updateSettings).not.toHaveBeenCalled();
});
