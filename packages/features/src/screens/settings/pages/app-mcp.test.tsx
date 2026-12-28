// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
import { SettingsHost } from "../settings-host";
import { BOT, MemoryNavigation, NOW, Providers, fakeClient, stubDom } from "../test-utils";

const windowOpen = vi.fn();
beforeAll(stubDom);
beforeEach(() => vi.stubGlobal("open", windowOpen.mockReset()));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const NOTION = {
  toolkit: "notion",
  name: "Notion",
  description: "Find pages",
  connected: false,
  category: "files",
  usageRank: null,
  connection: "mcp",
};
const DETAILS = {
  toolkit: "notion",
  name: "Notion",
  description: "Find pages",
  category: "files",
  tools: null,
  toolsCheckedOn: "2026-12-28",
  mcp: {
    developer: "Notion",
    website: "notion.com",
    scope: [{ actionClass: "read", text: "Find and open pages" }],
  },
};
const SIGN_IN = { id: "mcp_1", authorizationUrl: "https://mcp.notion.com/authorize?x=1", expiresAt: NOW };
const tool = (name: string, actionClass: string | null) => ({
  name,
  description: "",
  suggestedActionClass: "read",
  actionClass,
});
const SERVER = {
  id: "mcp_1",
  app: "notion",
  name: "Notion",
  url: "https://mcp.notion.com/mcp",
  status: "connected",
  authSecretName: null,
  signedIn: true,
  tools: [tool("search", "read"), tool("fetch", "read"), tool("create_page", "write"), tool("new_tool", null)],
  createdAt: NOW,
  updatedAt: NOW,
};
const COMPOSIO = {
  toolkit: "notion",
  name: "Notion",
  status: "connected",
  accountLabel: null,
  connectedAt: NOW,
  updatedAt: NOW,
};

function open(methods: Parameters<typeof fakeClient>[0] = {}, connections: object[] = []) {
  const href = { current: "" };
  const list = { configured: false, catalog: [NOTION], connections };
  const client = fakeClient({
    listApps: async () => list,
    refreshApps: async () => list,
    getApp: async () => DETAILS,
    listMcpServers: async () => [],
    listVendors: async () => [],
    listAgents: async () => [],
    listSecrets: async () => [],
    listBots: async () => [BOT],
    getBotSettings: async () => ({ disabledApps: [], disabledMcpServers: [] }),
    listRoutines: async () => ({ routines: [], triggers: [], agenda: [] }),
    cancelMcpSignIn: async () => ({ ok: true }),
    ...methods,
  });
  render(
    <Providers client={client}>
      <MemoryNavigation initial="/tasks?view=board&settings=apps&app=notion" hrefRef={href}>
        <SettingsHost />
      </MemoryNavigation>
    </Providers>,
  );
  return href;
}
const press = async (name: string | RegExp) => fireEvent.click(await screen.findByRole("button", { name }));
const disconnect = async () => {
  const menu = await screen.findByRole("button", { name: "Notion options" });
  fireEvent.pointerDown(menu, { button: 0, pointerType: "mouse" });
  fireEvent.mouseDown(menu, { button: 0 });
  fireEvent.click(menu);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Disconnect" }));
  return screen.findByRole("alertdialog", { name: "Disconnect Notion?" });
};

it("connects without a Composio Key, and then shows the tool review", async () => {
  let finished = false;
  const addMcpServer = vi.fn(async () => SIGN_IN);
  const href = open({
    addMcpServer,
    getMcpSignIn: async () => ({ id: "mcp_1", status: finished ? "connected" : "waiting", problem: null }),
    listMcpServers: async () => (finished ? [SERVER] : []),
  });
  // The scope is on the page before the sign-in.
  expect(await screen.findByText("Find and open pages")).toBeTruthy();
  expect(screen.getByText("Notion MCP server")).toBeTruthy();
  await waitFor(() =>
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Connect Notion" }).disabled).toBe(false),
  );
  await press("Connect Notion");
  await screen.findByText(/^mcp\.notion\.com asks you to sign in/);
  expect(addMcpServer).toHaveBeenCalledExactlyOnceWith({ app: "notion", signIn: "web" });
  expect(screen.queryByLabelText("Composio key")).toBeNull();
  expect(windowOpen).not.toHaveBeenCalled();
  await press("Sign in");
  expect(windowOpen).toHaveBeenCalledWith(SIGN_IN.authorizationUrl, "_blank", "noopener,noreferrer");
  finished = true;
  await waitFor(() => expect(href.current).toContain("mcp=mcp_1"), { timeout: 5_000 });
  expect(await screen.findByText("create_page")).toBeTruthy();
});

it("says why Notion did not connect, and permits a new try", async () => {
  const message = "Notion did not connect. Try again.";
  open({ addMcpServer: async () => Promise.reject(new Error(message)) });
  await screen.findByText("Find and open pages");
  await press("Connect Notion");
  expect(await screen.findByText(message)).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Connect Notion" }).disabled).toBe(false);
});

it("shows the confirmed tools by Action Class, and the tools to review", async () => {
  open({ listMcpServers: async () => [SERVER] });
  for (const text of ["Read", "2 tools", "Write", "To review"]) expect(await screen.findByText(text)).toBeTruthy();
  expect(screen.getByText(/search, fetch/)).toBeTruthy();
  expect(screen.queryByText("Find and open pages")).toBeNull();
  expect(screen.getByRole("button", { name: "Try in chat" })).toBeTruthy();
});

it("signs in again on the page of the App, and keeps the server", async () => {
  const signInMcpServer = vi.fn(async () => SIGN_IN);
  open({
    signInMcpServer,
    getMcpSignIn: async () => ({ id: "mcp_1", status: "waiting", problem: null }),
    listMcpServers: async () => [{ ...SERVER, status: "needs-sign-in" }],
  });
  await press("Sign in to Notion");
  await screen.findByText(/^mcp\.notion\.com asks you to sign in/);
  expect(signInMcpServer).toHaveBeenCalledWith("mcp_1", { signIn: "web" });
});

it("keeps the Composio connection apart: `Disconnect` of one keeps the other", async () => {
  const removeMcpServer = vi.fn(async () => ({ ok: true }));
  const disconnectApp = vi.fn();
  open({ listMcpServers: async () => [SERVER], removeMcpServer, disconnectApp }, [COMPOSIO]);
  expect(await screen.findByText("Through Composio")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Disconnect Notion from Composio" })).toBeTruthy();
  const dialog = await disconnect();
  expect(within(dialog).getByText(/The connection through Composio stays/)).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));
  await waitFor(() => expect(removeMcpServer).toHaveBeenCalledExactlyOnceWith("mcp_1"));
  expect(disconnectApp).not.toHaveBeenCalled();
});

it("says that the MCP server stays when the User disconnects Composio", async () => {
  open({ listMcpServers: async () => [SERVER] }, [COMPOSIO]);
  await press("Disconnect Notion from Composio");
  const dialog = await screen.findByRole("alertdialog", { name: "Disconnect Notion?" });
  expect(within(dialog).getByText(/The Notion MCP server stays connected/)).toBeTruthy();
});

it("keeps an old Composio connection without a change, and offers the MCP server beside it", async () => {
  open({}, [COMPOSIO]);
  expect(await screen.findByRole("button", { name: "Disconnect Notion from Composio" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Connect Notion" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Notion options" })).toBeNull();
});

it("asks for the Composio key only for Triggers", async () => {
  const addMcpServer = vi.fn();
  open({ addMcpServer });
  await screen.findByText("Triggers");
  await press("Connect Notion through Composio");
  expect(await screen.findByLabelText("Composio key")).toBeTruthy();
  expect(addMcpServer).not.toHaveBeenCalled();
});
