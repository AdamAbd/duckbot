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
  account: { id: "acc_1", name: null, identity: null, onForBots: true, connectedAt: NOW },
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
  accounts: [
    {
      ...{ id: "acc_c", name: null, identity: "old@example.com", status: "connected", onForBots: true },
      ...{ connectedAt: NOW, updatedAt: NOW },
    },
  ],
};
const serverOf = (id: string, name: string, over: object = {}) => ({
  ...SERVER,
  ...{ id, account: { ...SERVER.account, id: `acc_${id}`, name, onForBots: id === "mcp_1" } },
  ...over,
});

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
const openMenu = async (label: string) => {
  const menu = await screen.findByRole("button", { name: `${label} options` });
  fireEvent.pointerDown(menu, { button: 0, pointerType: "mouse" });
  fireEvent.mouseDown(menu, { button: 0 });
  fireEvent.click(menu);
};
const pick = async (label: string, item: string) => {
  await openMenu(label);
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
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

it("disconnects one account of either path with the same dialog, and says what stays", async () => {
  const disconnectAppAccount = vi.fn(async () => ({ configured: false, catalog: [NOTION], connections: [COMPOSIO] }));
  const pause = { kind: "routine", id: "r1", botId: BOT.id, title: "Weekly notes" };
  const getAppAccountPauses = vi.fn(async (_app: string, id: string) => ({ pauses: id === "acc_1" ? [pause] : [] }));
  open({ listMcpServers: async () => [SERVER], disconnectAppAccount, getAppAccountPauses }, [COMPOSIO]);
  await pick("old@example.com", "Disconnect");
  const composio = await screen.findByRole("alertdialog", { name: "Disconnect old@example.com?" });
  expect(
    within(composio).getByText(/Notion account stays connected\. They also lose the Triggers of Notion\./),
  ).toBeTruthy();
  fireEvent.click(within(composio).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());

  await pick("Notion account", "Disconnect");
  const dialog = await screen.findByRole("alertdialog", { name: "Disconnect Notion account?" });
  expect(within(dialog).getByText("Weekly notes")).toBeTruthy();
  expect(within(dialog).getByText(/old@example\.com stays connected/)).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));
  await waitFor(() =>
    expect(disconnectAppAccount).toHaveBeenCalledExactlyOnceWith("notion", "acc_1", { pauses: [pause] }),
  );
});

it("keeps an old Composio connection without a change, and offers the MCP server beside it", async () => {
  open({}, [COMPOSIO]);
  expect(await screen.findByText(/^Composio · Connected/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Connect Notion" })).toBeTruthy();
});

it("adds a second account: sign-in, its name, then its own tool review (#238)", async () => {
  let finished = false;
  const second = serverOf("mcp_2", "", { tools: [tool("search", null)] });
  const added = { ...second, account: { ...second.account, name: null, identity: "me@example.com" } };
  const signIn = { ...SIGN_IN, id: "mcp_2" };
  const addMcpServer = vi.fn(async () => signIn);
  const renameAppAccount = vi.fn(async () => ({ configured: false, catalog: [NOTION], connections: [] }));
  const href = open({
    addMcpServer,
    renameAppAccount,
    getMcpSignIn: async () => ({ id: "mcp_2", status: finished ? "connected" : "waiting", problem: null }),
    listMcpServers: async () => (finished ? [serverOf("mcp_1", "Work"), added] : [serverOf("mcp_1", "Work")]),
  });
  expect(await screen.findByText("1 of 5")).toBeTruthy();
  await screen.findByText("notion.com");
  fireEvent.click(screen.getByText("Add account"));
  await screen.findByText(/^mcp\.notion\.com asks you to sign in/);
  expect(addMcpServer).toHaveBeenCalledExactlyOnceWith({ app: "notion", signIn: "web", add: true });
  expect(screen.getByText("Waiting…")).toBeTruthy();
  await press("Sign in");
  finished = true;
  const dialog = await screen.findByRole("dialog", { name: "Name this account" }, { timeout: 5_000 });
  expect(within(dialog).getByText("me@example.com is connected.")).toBeTruthy();
  expect(href.current).not.toContain("mcp=");
  fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Personal" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(renameAppAccount).toHaveBeenCalledWith("notion", "acc_mcp_2", { name: "Personal" }));
  await waitFor(() => expect(href.current).toContain("mcp=mcp_2"));
});

it("keeps a click on `Add account` that comes before the details of the App", async () => {
  const addMcpServer = vi.fn(async () => ({ ...SIGN_IN, id: "mcp_2" }));
  let answer = (_: typeof DETAILS) => {};
  const getApp = vi.fn(() => new Promise<typeof DETAILS>((resolve) => (answer = resolve)));
  open({
    addMcpServer,
    getApp,
    getMcpSignIn: async () => ({ id: "mcp_2", status: "waiting", problem: null }),
    listMcpServers: async () => [serverOf("mcp_1", "Work")],
  });
  const add = await screen.findByText("Add account");
  fireEvent.click(add);
  fireEvent.click(add);
  expect(addMcpServer).not.toHaveBeenCalled();
  answer(DETAILS);
  await screen.findByText(/^mcp\.notion\.com asks you to sign in/);
  expect(addMcpServer).toHaveBeenCalledExactlyOnceWith({ app: "notion", signIn: "web", add: true });
  expect(getApp).toHaveBeenCalledOnce();
});

it("shows the state of each account in its row, and signs in only to the selected one (#238)", async () => {
  const signInMcpServer = vi.fn(async () => ({ ...SIGN_IN, id: "mcp_2" }));
  const problem = "You signed in to a different Notion account, so Duck Bot added it as a new one.";
  const list = [serverOf("mcp_1", "Work"), serverOf("mcp_2", "Home", { status: "needs-sign-in" })];
  const listMcpServers = vi.fn(async () => list);
  open({
    signInMcpServer,
    listMcpServers,
    getMcpSignIn: async () => ({ id: "mcp_2", status: "failed", problem }),
  });
  expect(await screen.findByText("2 of 5")).toBeTruthy();
  // The other account still works.
  expect(screen.getByRole("button", { name: "Try in chat" })).toBeTruthy();
  expect(screen.getByText("Sign in again")).toBeTruthy();
  await press("Sign in to Notion as Home");
  await screen.findByText(/^mcp\.notion\.com asks you to sign in/);
  expect(signInMcpServer).toHaveBeenCalledExactlyOnceWith("mcp_2", { signIn: "web" });
  const reads = listMcpServers.mock.calls.length;
  await press("Sign in");
  expect(await screen.findByText(problem)).toBeTruthy();
  // The list then has the new account.
  await waitFor(() => expect(listMcpServers.mock.calls.length).toBeGreaterThan(reads));
});

it("asks for the Composio key only for Triggers", async () => {
  const addMcpServer = vi.fn();
  open({ addMcpServer });
  await screen.findByText("Triggers");
  await press("Connect Notion through Composio");
  expect(await screen.findByLabelText("Composio key")).toBeTruthy();
  expect(addMcpServer).not.toHaveBeenCalled();
});

const PAGE = "https://keys.vendor.org/api-keys";
const withKey = {
  listApps: async () => ({ configured: false, catalog: [NOTION], connections: [] }),
  getApp: async () => ({
    ...DETAILS,
    mcp: { ...DETAILS.mcp, key: { page: PAGE, host: "mcp.notion.com" }, inComposio: false },
  }),
};
const KEY_SERVER = { ...SERVER, signedIn: false, authSecretName: "NOTION_KEY" };
const typeKey = async (value: string) =>
  fireEvent.change(await screen.findByLabelText("Notion key"), { target: { value } });
const pressConnect = async () => {
  await screen.findByText(/You see each tool after you connect/);
  await press("Connect Notion");
};

it("asks for the key before it connects, links to the page of the vendor, and opens the tool review", async () => {
  let added = false;
  const server = { ...KEY_SERVER, tools: [tool("search", null)] };
  const addMcpServer = vi.fn(async () => {
    added = true;
    return server;
  });
  const href = open({ ...withKey, addMcpServer, listMcpServers: async () => (added ? [server] : []) });
  await pressConnect();
  const dialog = await screen.findByRole("dialog", { name: "Connect Notion" });
  expect(addMcpServer).not.toHaveBeenCalled();
  expect(screen.queryByText("In your Vault")).toBeNull();
  fireEvent.click(within(dialog).getByRole("button", { name: "Open Notion" }));
  expect(windowOpen).toHaveBeenCalledWith(PAGE, "_blank", "noopener,noreferrer");
  await typeKey(" sample-app-key ");
  fireEvent.click(within(dialog).getByRole("button", { name: "Connect" }));
  await waitFor(() => expect(href.current).toContain("mcp=mcp_1"));
  expect(addMcpServer).toHaveBeenCalledExactlyOnceWith({
    app: "notion",
    signIn: "web",
    key: { value: "sample-app-key" },
  });
  expect(await screen.findByLabelText("search action class")).toBeTruthy();
});

it("shows at the field that the key is refused, and connects nothing", async () => {
  const message = "Notion refused this key. Check the key, or create a new one.";
  const addMcpServer = vi.fn(async () => Promise.reject(new Error(message)));
  const href = open({ ...withKey, addMcpServer });
  await pressConnect();
  const dialog = await screen.findByRole("dialog", { name: "Connect Notion" });
  await typeKey("sample wrong key");
  fireEvent.click(within(dialog).getByRole("button", { name: "Connect" }));
  expect(await within(dialog).findByText("Enter the key, without spaces.")).toBeTruthy();
  expect(addMcpServer).not.toHaveBeenCalled();
  await typeKey("sample-wrong-key");
  fireEvent.click(within(dialog).getByRole("button", { name: "Connect" }));
  const error = await within(dialog).findByText(message);
  const field = screen.getByLabelText<HTMLInputElement>("Notion key");
  expect(field.getAttribute("aria-describedby")).toBe(error.id);
  expect(field.value).toBe("");
  expect(href.current).not.toContain("mcp=");
});

it("uses a Secret from Vault for the same host only after a click", async () => {
  const secret = (name: string, host: string) => ({
    id: `sec_${name}`,
    name,
    kind: "tool",
    backend: "built-in",
    vendor: null,
    binding: { host, header: "authorization", scheme: "Bearer " },
    hint: "••••ey-1",
    lastUsedOn: null,
    available: true,
    createdAt: NOW,
    updatedAt: NOW,
  });
  const addMcpServer = vi.fn(async () => KEY_SERVER);
  open({
    ...withKey,
    addMcpServer,
    listSecrets: async () => [secret("OLD_KEY", "mcp.notion.com"), secret("OTHER", "mcp.other.org")],
  });
  await pressConnect();
  await screen.findByText("In your Vault");
  expect(screen.queryByRole("button", { name: "Use OTHER" })).toBeNull();
  expect(addMcpServer).not.toHaveBeenCalled();
  await press("Use OLD_KEY");
  await waitFor(() =>
    expect(addMcpServer).toHaveBeenCalledExactlyOnceWith({ app: "notion", signIn: "web", key: { secret: "OLD_KEY" } }),
  );
});

it("asks for a key when the connection has none, and stays on the page after it", async () => {
  const addMcpServer = vi.fn(async () => KEY_SERVER);
  const href = open({
    ...withKey,
    addMcpServer,
    listMcpServers: async () => [{ ...KEY_SERVER, authSecretName: null, status: "needs-sign-in" }],
  });
  expect(await screen.findByText("Needs a key")).toBeTruthy();
  await waitFor(() =>
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Add key Notion" }).disabled).toBe(false),
  );
  await press("Add key Notion");
  await typeKey("sample-app-key");
  await press("Add");
  await waitFor(() => expect(addMcpServer).toHaveBeenCalledOnce());
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add the Notion key" })).toBeNull());
  expect(href.current).not.toContain("mcp=mcp_1");
});

it("offers to replace the key of a connected App", async () => {
  open({ ...withKey, listMcpServers: async () => [KEY_SERVER] });
  await screen.findByText("To review");
  await screen.findByText("notion.com");
  await pick("Notion account", "Replace key");
  expect(await screen.findByRole("dialog", { name: "Replace the Notion key" })).toBeTruthy();
});

it("changes the key of the selected account when the App has more (#238)", async () => {
  const addMcpServer = vi.fn(async () => KEY_SERVER);
  const list = ["Work", "Home"].map((name, i) => ({
    ...KEY_SERVER,
    ...serverOf(`mcp_${i + 1}`, name),
    signedIn: false,
  }));
  open({ ...withKey, addMcpServer, listMcpServers: async () => list });
  await screen.findByText("notion.com");
  await pick("Home", "Replace key");
  await typeKey("sample-app-key");
  await press("Replace");
  const key = { value: "sample-app-key" };
  await waitFor(() =>
    expect(addMcpServer).toHaveBeenCalledExactlyOnceWith({ app: "notion", signIn: "web", key, server: "mcp_2" }),
  );
});

it("asks for a client ID on the page of the App", async () => {
  const ask = {
    needsClientId: true,
    callbackUrl: "https://duck.example.org/api/mcp/callback",
    issuer: "https://auth.vendor.org",
    clientPage: "https://api.slack.com/apps",
  };
  const addMcpServer = vi.fn(async (body: object) => ("client" in body ? SIGN_IN : ask));
  open({ addMcpServer });
  await screen.findByText("Find and open pages");
  await press("Connect Notion");
  expect(await screen.findByText("Notion needs a client ID")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Client ID"), { target: { value: "own-client" } });
  await press("Continue");
  await screen.findByText(/^mcp\.notion\.com asks you to sign in/);
  expect(addMcpServer).toHaveBeenLastCalledWith({
    app: "notion",
    signIn: "web",
    client: { id: "own-client", issuer: ask.issuer },
  });
});

it("counts the MCP server and the Composio accounts together", async () => {
  const accounts = ["a", "b", "c", "d"].map((id, i) => ({
    id,
    name: null,
    identity: `${id}@example.com`,
    status: "connected",
    onForBots: i === 0,
    connectedAt: NOW,
    updatedAt: NOW,
  }));
  open({ listMcpServers: async () => [SERVER] }, [{ ...COMPOSIO, accounts }]);
  expect(await screen.findByText("5 of 5")).toBeTruthy();
  expect(screen.queryByText("Add account")).toBeNull();
  cleanup();
  open({}, [{ ...COMPOSIO, accounts }]);
  expect(await screen.findByText("4 of 5")).toBeTruthy();
  expect(screen.getByText("Add account")).toBeTruthy();
});
