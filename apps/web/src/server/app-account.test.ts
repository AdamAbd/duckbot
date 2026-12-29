import type { AccountPause } from "@duckbot/domain";
import { beforeEach, expect, it, vi } from "vite-plus/test";

const steps: string[] = [];
const step = (name: string) => vi.fn(async (..._args: unknown[]) => void steps.push(name));
const account = (id: string) => ({ id, status: "connected", connectedAt: "2026-12-29T09:00:00.000Z" });
const apps = { list: [] as object[], servers: [] as object[] };
/** Added by a Bot during `Disconnect`. */
const late: AccountPause[] = [];
const needed: Record<string, AccountPause[]> = {};
const bot = (id: string) => ({
  pausesWithoutAccount: async () => needed[id] ?? [],
  pauseShown: vi.fn(async (..._args: unknown[]) => {
    steps.push(`pause ${id}`);
    needed[id] = late.splice(0);
  }),
  pauseAppTriggers: step(`pause Triggers ${id}`),
  keepNextAccountOff: step(`keep off ${id}`),
});
const bots = [bot("a"), bot("b")];
const hub = {
  listApps: async () => apps.list,
  listCustomMcpServers: async () => apps.servers,
  endAppAccount: step("end"),
  removeAppAccount: step("remove"),
  disconnectApp: step("all"),
};
vi.mock("#/server/bots", () => ({
  hubStub: async () => hub,
  forEachBot: (_user: string, fn: (stub: unknown) => Promise<unknown>) => Promise.all(bots.map(fn)),
}));
const { accountPauses, disconnectAccount, disconnectApp, keepNextAccountOff } = await import("./app-account");

const pause = (botId: string, title = "Morning mail"): AccountPause => ({ kind: "routine", id: "r1", botId, title });
const gmail = (...ids: string[]) => (apps.list = [{ toolkit: "gmail", name: "Gmail", accounts: ids.map(account) }]);
beforeEach(() => {
  vi.clearAllMocks();
  steps.length = 0;
  gmail("work", "personal");
  apps.servers = [];
  Object.assign(needed, { a: [pause("a")], b: [pause("b")] });
});

it("lists what pauses for all Bots, and nothing for an account that is gone", async () => {
  expect(await accountPauses("user_1", "gmail", "work")).toEqual([pause("a"), pause("b")]);
  expect(await accountPauses("user_1", "gmail", "other")).toBeNull();
  expect(await accountPauses("user_1", "slack", "work")).toBeNull();
});

it("deletes at Composio, then pauses, then removes the record", async () => {
  const shown = [pause("a"), pause("b")];
  expect(await disconnectAccount("user_1", "gmail", "work", shown)).toBe(true);
  expect(steps).toEqual(["end", "pause a", "pause b", "remove"]);
  expect(bots[0]!.pauseShown).toHaveBeenCalledExactlyOnceWith("gmail", "work", shown);
});

it.each([
  ["a new Routine", [pause("a")]],
  ["a Routine with a new title", [pause("a", "Old title"), pause("b")]],
])("changes nothing when %s was not in the dialog", async (_name, shown) => {
  expect(await disconnectAccount("user_1", "gmail", "work", shown)).toBe(false);
  expect(steps).toEqual([]);
});

it("continues when a Routine of the dialog does not need the account any more", async () => {
  needed["b"] = [];
  expect(await disconnectAccount("user_1", "gmail", "work", [pause("a"), pause("b")])).toBe(true);
});

it("keeps the App off for a Bot that had it off, when the last account goes", async () => {
  gmail("work");
  await disconnectAccount("user_1", "gmail", "work", [pause("a"), pause("b")]);
  expect(steps).toEqual(["end", "pause a", "pause b", "keep off a", "keep off b", "remove"]);
});

it("keeps the record when Composio does not delete the account, or a pause fails", async () => {
  const shown = [pause("a"), pause("b")];
  hub.endAppAccount.mockRejectedValueOnce(new Error("Composio"));
  await expect(disconnectAccount("user_1", "gmail", "work", shown)).rejects.toThrow("Composio");
  expect(steps).toEqual([]);
  bots[1]!.pauseShown.mockRejectedValueOnce(new Error("stopped"));
  await expect(disconnectAccount("user_1", "gmail", "work", shown)).rejects.toThrow("stopped");
  expect(steps).not.toContain("remove");
});

it("has nothing to do for an account that is gone", async () => {
  expect(await disconnectAccount("user_1", "gmail", "other", [])).toBe(true);
  expect(steps).toEqual([]);
});

it("keeps the record and shows a Routine that a Bot added during `Disconnect`, then ends with it", async () => {
  late.push(pause("a", "Late mail"));
  expect(await disconnectAccount("user_1", "gmail", "work", [pause("a"), pause("b")])).toBe(false);
  expect(steps).toEqual(["end", "pause a", "pause b"]);
  const now = await accountPauses("user_1", "gmail", "work");
  expect(now).toEqual([pause("a", "Late mail")]);
  expect(await disconnectAccount("user_1", "gmail", "work", now!)).toBe(true);
  expect(steps.at(-1)).toBe("remove");
});

it("pauses the Triggers of an App after all its accounts are gone", async () => {
  await disconnectApp("user_1", "gmail");
  expect(steps).toEqual(["keep off a", "keep off b", "all", "pause Triggers a", "pause Triggers b"]);
});

it("handles an MCP account of the same App with the same steps (#238)", async () => {
  gmail("work");
  const at = "2026-12-29T09:00:00.000Z";
  const { id, onForBots } = { id: "acc_m", onForBots: false };
  apps.servers = [{ id: "mcp_1", app: "gmail", createdAt: at, account: { id, onForBots, connectedAt: at } }];
  const shown = (await accountPauses("user_1", "gmail", id))!;
  expect(shown).toEqual([pause("a"), pause("b")]);
  expect(await disconnectAccount("user_1", "gmail", id, shown)).toBe(true);
  expect(steps).toEqual(["end", "pause a", "pause b", "remove"]);
  steps.length = 0;
  // The MCP account stays, so the App has no next first account.
  await disconnectApp("user_1", "gmail");
  expect(steps).toEqual(["all", "pause Triggers a", "pause Triggers b"]);
  steps.length = 0;
  apps.list = [];
  await keepNextAccountOff("user_1", "gmail", id);
  expect(steps).toEqual(["keep off a", "keep off b"]);
});
