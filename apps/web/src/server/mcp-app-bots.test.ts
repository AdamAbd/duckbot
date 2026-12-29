import type { AppConnection, BotSettings, McpServerInfo } from "@duckbot/domain";
import { beforeEach, expect, it, vi } from "vite-plus/test";

type Settings = Pick<BotSettings, "disabledApps" | "disabledMcpServers" | "appAccountChoices">;
const bot = (over: Partial<Settings> = {}) => {
  let settings: Settings = { disabledApps: [], disabledMcpServers: [], appAccountChoices: {}, ...over };
  return {
    getSettings: async () => settings,
    updateSettings: vi.fn(async (change: Partial<Settings>) => void (settings = { ...settings, ...change })),
  };
};
let bots: ReturnType<typeof bot>[] = [];
vi.mock("#/server/bots", () => ({
  forEachBot: (_user: string, fn: (stub: unknown) => Promise<void>) => Promise.all(bots.map(fn)),
}));
const { keepAppOff, keepComposioAppOff, keepNextServerOff } = await import("./mcp-app-bots");
const server = (id: string, app: string | null = "notion", actionClass: string | null = "read") =>
  ({ id, app, tools: [{ name: "search", actionClass }] }) as McpServerInfo;
const off = () => Promise.all(bots.map(async (b) => (await b.getSettings()).disabledMcpServers));

beforeEach(() => {
  bots = [
    bot({ disabledApps: ["notion"], disabledMcpServers: ["mcp_0"] }),
    bot(),
    bot({ disabledApps: ["notion"], disabledMcpServers: ["mcp_1"] }),
  ];
});

it("keeps an App off for each Bot where the User turned it off", async () => {
  await keepAppOff("user_1", server("mcp_1"));
  expect(bots[0]!.updateSettings).toHaveBeenCalledExactlyOnceWith({ disabledMcpServers: ["mcp_0", "mcp_1"] });
  expect(bots[1]!.updateSettings).not.toHaveBeenCalled();
  expect(bots[2]!.updateSettings).not.toHaveBeenCalled();
});

it("changes nothing for a custom MCP server", async () => {
  await keepAppOff("user_1", server("mcp_1", null));
  await keepNextServerOff("user_1", server("mcp_1", null));
  for (const b of bots) expect(b.updateSettings).not.toHaveBeenCalled();
});

it("keeps `Off` after Disconnect and a new connection, only for the Bot that had it", async () => {
  bots = [bot({ disabledMcpServers: ["mcp_1", "mcp_9"] }), bot()];
  await keepNextServerOff("user_1", server("mcp_1"));
  // A connection without a confirmed tool changes nothing.
  await keepNextServerOff("user_1", server("mcp_2", "notion", null));
  // A server of another App.
  await keepAppOff("user_1", server("mcp_3", "linear"));
  await keepAppOff("user_1", server("mcp_4"));
  expect(await off()).toEqual([["mcp_1", "mcp_9", "mcp_4"], []]);
  // The User turns it on. The next connection is then on too.
  await bots[0]!.updateSettings({ disabledMcpServers: ["mcp_9"] });
  await keepNextServerOff("user_1", server("mcp_4"));
  await keepAppOff("user_1", server("mcp_5"));
  expect(await off()).toEqual([["mcp_9"], []]);
});

it("turns the App off before Disconnect only for a Bot that has each account off", async () => {
  const account = (id: string, onForBots: boolean) => ({ id, onForBots, status: "connected", connectedAt: "x" });
  const gmail = { toolkit: "gmail", status: "connected", accounts: [account("a", true), account("b", false)] };
  bots = [bot({ appAccountChoices: { a: false } }), bot(), bot({ appAccountChoices: { a: false, b: true } })];
  await keepComposioAppOff("user_1", gmail as unknown as AppConnection);
  expect(bots[0]!.updateSettings).toHaveBeenCalledExactlyOnceWith({ disabledApps: ["gmail"] });
  expect(bots[1]!.updateSettings).not.toHaveBeenCalled();
  expect(bots[2]!.updateSettings).not.toHaveBeenCalled();
});
