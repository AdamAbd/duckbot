import type { McpServerInfo } from "@duckbot/domain";
import { beforeEach, expect, it, vi } from "vite-plus/test";

const bot = { keepAppOff: vi.fn(async () => {}), keepNextServerOff: vi.fn(async () => {}) };
vi.mock("#/server/bots", () => ({
  forEachBot: (_user: string, fn: (stub: unknown) => Promise<void>) => fn(bot),
}));
const { keepAppOff, keepNextServerOff } = await import("./mcp-app-bots");
const server = (app: string | null, actionClass: string | null = "read") =>
  ({ id: "mcp_1", app, tools: [{ name: "search", actionClass }] }) as McpServerInfo;
beforeEach(() => vi.clearAllMocks());

it("tells each Bot about a new connection and a Disconnect of an App", async () => {
  await keepAppOff("user_1", server("notion", null));
  expect(bot.keepAppOff).toHaveBeenCalledExactlyOnceWith("notion", "mcp_1");
  await keepNextServerOff("user_1", server("notion"));
  expect(bot.keepNextServerOff).toHaveBeenCalledExactlyOnceWith("notion", "mcp_1");
});

it("changes nothing for a custom MCP server, or for a connection that no Bot had", async () => {
  await keepAppOff("user_1", server(null));
  await keepNextServerOff("user_1", server(null));
  await keepNextServerOff("user_1", server("notion", null));
  expect(bot.keepAppOff).not.toHaveBeenCalled();
  expect(bot.keepNextServerOff).not.toHaveBeenCalled();
});
