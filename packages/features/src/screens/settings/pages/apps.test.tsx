// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { SettingsHost } from "../settings-host";
import { MemoryNavigation, NOW, Providers, fakeClient, stubDom } from "../test-utils";

beforeAll(stubDom);
afterEach(cleanup);

const app = (toolkit: string, category: string | null, usageRank: number | null = null) => ({
  toolkit,
  name: toolkit[0]!.toUpperCase() + toolkit.slice(1),
  description: `${toolkit} text`,
  connected: false,
  category,
  usageRank,
});
const CATALOG = [app("gmail", "email"), app("linear", "tasks"), app("notion", "files"), app("sentry", "developer")];
const connection = (toolkit: string, status = "connected", connectedAt: string | null = NOW) => ({
  toolkit,
  name: toolkit[0]!.toUpperCase() + toolkit.slice(1),
  status,
  accountLabel: null,
  connectedAt,
  updatedAt: NOW,
});
const server = (status: string, actionClass: string | null) => ({
  id: "m1",
  name: "Acme CRM",
  url: "https://acme.test/mcp",
  status,
  tools: [{ name: "lookup", description: "", actionClass, suggestedActionClass: "read" }],
});

function open(query: string, apps: object = {}, methods: Parameters<typeof fakeClient>[0] = {}) {
  const href = { current: "" };
  const client = fakeClient({
    listApps: async () => ({ configured: true, catalog: CATALOG, connections: [], ...apps }),
    listMcpServers: async () => [],
    listVendors: async () => [],
    listAgents: async () => [],
    listSecrets: async () => [],
    ...methods,
  });
  render(
    <Providers client={client}>
      <MemoryNavigation initial={`/tasks?view=board&settings=apps${query}`} hrefRef={href}>
        <SettingsHost />
      </MemoryNavigation>
    </Providers>,
  );
  return href;
}
const section = async (name: string) => (await screen.findByRole("heading", { name })).closest("section")!;
const cards = (el: HTMLElement) => within(el).getAllByRole("listitem");

it("opens the catalog without a Composio key, and `Connect` shows the page of the App first", async () => {
  const connectApp = vi.fn();
  const href = open("", { configured: false }, { connectApp });
  expect(cards(await section("Start here")).map((c) => c.textContent)).toEqual([
    expect.stringContaining("Notion"),
    expect.stringContaining("Gmail"),
  ]);
  expect(screen.getByRole("button", { name: "Search 4 Apps" })).toBeTruthy();
  expect(screen.getByText("Add your Composio key")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Connect Linear" }));
  expect(href.current).toBe("/tasks?view=board&settings=apps&app=linear");
  expect(connectApp).not.toHaveBeenCalled();
});

it("says `Most used` only when the file has the usage order, and uses that order", async () => {
  open("");
  expect(cards(await section("More Apps"))).toHaveLength(2);
  expect(screen.queryByRole("heading", { name: "Most used" })).toBeNull();
  cleanup();
  open("", { catalog: [app("linear", "tasks", 2), app("gmail", "email", 0), app("sentry", "developer", 1)] });
  expect(cards(await section("Most used")).map((c) => c.textContent?.includes("Sentry"))).toEqual([true, false]);
});

it("filters by category and by search, and offers a custom MCP server when nothing matches", async () => {
  const href = open("");
  fireEvent.click(await screen.findByRole("button", { name: "Developer" }));
  expect(cards(await section("Developer"))).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Search 4 Apps" }));
  const field = screen.getByRole("searchbox", { name: /Apps$/ });
  fireEvent.change(field, { target: { value: "LINEAR" } });
  expect(cards(await section("Results"))).toHaveLength(1);
  expect(href.current).toBe("/tasks?view=board&settings=apps&q=LINEAR");
  fireEvent.change(field, { target: { value: "mailboat" } });
  expect(await screen.findByText("No Apps found")).toBeTruthy();
  fireEvent.click(screen.getAllByRole("button", { name: "Add custom MCP" }).at(-1)!);
  expect(href.current).toBe("/tasks?view=board&settings=apps&add=mcp");
});

it("counts what the User has, and lists an App that needs the User first", async () => {
  const connectApp = vi.fn(async () => Promise.reject(new Error("stop")));
  const href = open(
    "",
    {
      connections: [
        connection("gmail"),
        connection("linear", "needs-sign-in", null),
        connection("notion", "needs-sign-in"),
      ],
    },
    { connectApp, listMcpServers: async () => [server("connected", "read")] },
  );
  // Linear never connected, so it does not count.
  fireEvent.click(await screen.findByRole("button", { name: "3 connected" }));
  expect(href.current).toBe("/tasks?view=board&settings=apps&show=connected");
  const headings = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
  expect(headings).toEqual(["Needs you", "Connected"]);
  expect(cards(await section("Needs you")).map((c) => c.textContent)).toEqual([
    expect.stringContaining("Sign in again"),
    expect.stringContaining("Sign-in not finished"),
  ]);
  expect(cards(await section("Connected")).map((c) => c.textContent)).toEqual([
    expect.stringContaining("1 account"),
    expect.stringContaining("Custom, 1 tool"),
  ]);
  fireEvent.click(screen.getByRole("button", { name: "Sign in to Notion" }));
  await waitFor(() => expect(connectApp).toHaveBeenCalledWith("notion", undefined));
  fireEvent.click(screen.getByRole("button", { name: "Custom" }));
  fireEvent.click(await screen.findByRole("button", { name: /Acme CRM/ }));
  expect(href.current).toBe("/tasks?view=board&settings=apps&mcp=m1");
  fireEvent.click(await screen.findByRole("button", { name: "Back" }));
  expect(href.current).toBe("/tasks?view=board&settings=apps&show=connected");
});

it("puts a custom MCP server with new tools first", async () => {
  open("&show=connected", {}, { listMcpServers: async () => [server("connected", null)] });
  expect((await section("Needs you")).textContent).toContain("1 tool to review");
});

it("lists an App with accounts through Composio and MCP one time, and opens its page (#238)", async () => {
  const notion = { ...server("connected", "read"), id: "m2", name: "Notion", app: "notion" };
  const href = open(
    "&show=connected",
    {
      configured: false,
      catalog: [{ ...app("notion", "files"), connection: "mcp" }],
      connections: [connection("notion")],
    },
    { listMcpServers: async () => [notion] },
  );
  const rows = cards(await section("Connected")).map((c) => c.textContent);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toContain("2 accounts");
  fireEvent.click(screen.getByTestId("app-notion"));
  expect(href.current).toBe("/tasks?view=board&settings=apps&show=connected&app=notion");
});

it("says which account of an App needs the User (#238)", async () => {
  const account = (name: string) => ({ id: `acc_${name}`, name, identity: null, onForBots: true, connectedAt: NOW });
  const notion = (id: string, name: string, over: object = {}) => ({
    ...{ ...server("connected", "read"), id, name: "Notion", app: "notion", account: account(name) },
    ...over,
  });
  const list = { catalog: [{ ...app("notion", "files"), connection: "mcp" }], connections: [] };
  open("&show=connected", list, {
    listMcpServers: async () => [
      notion("m1", "Work"),
      notion("m2", "Home", { signedIn: true, status: "needs-sign-in" }),
    ],
  });
  expect((await section("Needs you")).textContent).toContain("Home · Sign in again");
  cleanup();
  open("&show=connected", list, {
    listMcpServers: async () => [
      notion("m1", "Work"),
      { ...server("connected", null), ...notion("m2", "Home"), tools: server("connected", null).tools },
    ],
  });
  expect((await section("Needs you")).textContent).toContain("Home · 1 tool to review");
});

it("keeps the connected Apps when the MCP servers do not load", async () => {
  open(
    "&show=connected",
    { connections: [connection("gmail")] },
    { listMcpServers: async () => Promise.reject(new Error("x")) },
  );
  expect(await section("Connected")).toBeTruthy();
  expect(screen.getByText("MCP servers did not load")).toBeTruthy();
});

it.each(["", "&show=connected"])("shows loading, then `Apps did not load`, and tries again (%s)", async (query) => {
  let fail: (error: Error) => void = () => {};
  const listApps = vi
    .fn()
    .mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
    .mockImplementation(async () => ({ configured: true, catalog: CATALOG, connections: [connection("gmail")] }));
  open(query, {}, { listApps });
  expect(await screen.findByRole("progressbar", { name: "Loading" })).toBeTruthy();
  fail(new Error("offline"));
  expect(await screen.findByText("Apps did not load")).toBeTruthy();
  if (!query) expect(screen.getByRole("button", { name: "Add custom MCP" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await section(query ? "Connected" : "Start here")).toBeTruthy();
});

it("sends the User from an empty connected list to the catalog", async () => {
  const href = open("&show=connected");
  fireEvent.click(await screen.findByRole("button", { name: "Browse Apps" }));
  expect(href.current).toBe("/tasks?view=board&settings=apps");
});

it("does not say `0 connected` after a first sign-in that did not finish", async () => {
  open("", { connections: [connection("gmail", "needs-sign-in", null)] });
  expect(await screen.findByRole("button", { name: "1 needs sign-in" })).toBeTruthy();
});

it("finishes a sign-in that started in the catalog", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const started = { ...connection("gmail", "needs-sign-in", null), updatedAt: new Date().toISOString() };
    const refreshApps = vi.fn(async () => ({
      configured: true,
      catalog: CATALOG,
      connections: [connection("gmail")],
    }));
    open("&show=connected", { connections: [started] }, { refreshApps });
    expect(await section("Needs you")).toBeTruthy();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(await section("Connected")).toBeTruthy();
    await vi.advanceTimersByTimeAsync(9_000);
    expect(refreshApps).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});
