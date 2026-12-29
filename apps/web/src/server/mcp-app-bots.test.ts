import type { McpServerInfo } from "@duckbot/domain";
import { beforeEach, expect, it, vi } from "vite-plus/test";

const bot = { keepAppOff: vi.fn(async () => {}) };
vi.mock("#/server/bots", () => ({
  forEachBot: (_user: string, fn: (stub: unknown) => Promise<void>) => fn(bot),
}));
const { keepAppOff } = await import("./mcp-app-bots");
const server = (app: string | null) => ({ id: "mcp_1", app }) as McpServerInfo;
beforeEach(() => vi.clearAllMocks());

it("tells each Bot about a new connection of an App, and not of a custom MCP server", async () => {
  await keepAppOff("user_1", server(null));
  expect(bot.keepAppOff).not.toHaveBeenCalled();
  await keepAppOff("user_1", server("notion"));
  expect(bot.keepAppOff).toHaveBeenCalledExactlyOnceWith("notion", "mcp_1");
});
