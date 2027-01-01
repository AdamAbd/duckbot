import { execFile } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { createApiClient, type ApiClient } from "@duckbot/data";
import type { McpSignIn, TurnState } from "@duckbot/domain";
import { afterAll, beforeAll, beforeEach, expect, it } from "vite-plus/test";
import WebSocket from "ws";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * Sign-in to an MCP server with OAuth (#199), in a real browser and against a fake OAuth and MCP server.
 * The fake runs in this process, so the browser commands here do not block it: a command can wait for a page of the fake.
 */
const BOT = "chief-of-staff";
const email = `mcp-sign-in-${crypto.randomUUID()}@example.test`;
const password = "password-e2e-1234";
const SESSION = `mcp-sign-in-${process.pid}`;
const TOKENS = /sample-mcp-(access|refresh)-token/;

let servers: Servers;
let b: Browser;
let api: ApiClient;
let otherSession: ApiClient;

function client(): ApiClient {
  let token: string | null = null;
  return createApiClient({
    baseUrl: servers.webUrl,
    auth: { kind: "bearer", getToken: () => token, onToken: (next) => void (token = next) },
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", servers.webUrl);
      return fetch(input, { ...init, headers });
    },
  });
}
/** One command of the browser, for example `tab t1`. */
async function agent<T = unknown>(...args: string[]): Promise<T> {
  const { stdout } = await promisify(execFile)("agent-browser", ["--session", SESSION, "--json", ...args], {
    timeout: 30_000,
  }).catch((error: { stdout?: string }) => {
    // The reason is in the output, not in the message.
    throw new Error(`agent-browser ${args.join(" ")}: ${error.stdout}`, { cause: error });
  });
  return (JSON.parse(stdout) as { data: T }).data;
}
const js = async <T>(expression: string) => (await agent<{ result: T }>("eval", expression)).result;
async function until<T>(read: () => Promise<T>, what: string, timeoutMs = 20_000): Promise<void> {
  const end = Date.now() + timeoutMs;
  let last: unknown;
  while (Date.now() < end) {
    try {
      if (await read()) return;
    } catch (error) {
      last = error;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  const page = await js<string>("location.href + document.body.innerText.slice(-1000)");
  throw new Error(`Timed out: ${what}\n${page}`, { cause: last });
}
const text = () => js<string>("document.body.innerText");
const address = () => js<string>("location.href");
const shows = (part: string) => until(async () => (await text()).includes(part), part);
/** A click of the pointer: only this one can open a tab. */
async function press(name: string): Promise<void> {
  const mark = `(() => {
    document.querySelectorAll("[data-press]").forEach((e) => e.removeAttribute("data-press"));
    const name = (e) => (e.getAttribute("aria-label") || e.textContent || "").trim();
    const x = [...(document.querySelector("[role=alertdialog]") ?? document).querySelectorAll("button, a, [role=menuitem]")].find((e) => e.getClientRects().length && !e.disabled && name(e) === ${JSON.stringify(name)});
    // The click goes to a point. Data that arrives late can move the button away from it.
    const box = x?.getBoundingClientRect();
    const place = box ? ${JSON.stringify(name)} + box.x + "," + box.y : "";
    const still = !!place && window.pressPlace === place;
    window.pressPlace = place;
    x?.setAttribute("data-press", "");
    return still;
  })()`;
  await until(() => js<boolean>(mark), name);
  await agent("click", "[data-press]");
}
/** Go to the newest tab with this text in its address. */
const toTab = (part: string) =>
  until(async () => {
    const { tabs } = await agent<{ tabs: Array<{ url: string; tabId: string }> }>("tab", "list");
    const tab = tabs.filter((t) => t.url.includes(part)).at(-1);
    if (tab) await agent("tab", tab.tabId);
    return tab;
  }, `tab ${part}`);
/** Each file of D1 and the Durable Objects, as it is on the disk. */
const disk = () =>
  readdirSync(servers.stateDir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => {
      try {
        return readFileSync(join(f.parentPath, f.name), "latin1");
      } catch (error) {
        // SQLite removes its `-shm` and `-wal` files when it closes a database. Their data is in the database then.
        if ((error as NodeJS.ErrnoException).code === "ENOENT" && /-(shm|wal)$/.test(f.name)) return "";
        throw error;
      }
    })
    .join("\n");
const url = () => `${servers.fakeUrl}/signin/mcp`;
/** Fill the form, connect, and open the page of the vendor in a new tab. */
async function openVendorPage(name: string): Promise<void> {
  await agent("tab", "t1");
  await agent("open", `${servers.webUrl}/chat/${BOT}?settings=apps&add=mcp`);
  await until(() => js<boolean>(`!!document.querySelector("#mcp-name")`), "form");
  await agent("fill", "#mcp-name", name);
  await agent("fill", "#mcp-url", url());
  await press("Connect");
  await shows(`Sign in to ${name}`);
  await press("Sign in");
  await toTab("/as/authorize");
  await shows("Vendor sign-in");
}

beforeAll(async () => {
  servers = await startServers({ webPort: 3183, emulatePort: 4183, fakePort: 4283 });
  api = client();
  await api.signUpEmail({ name: "Alex Adams", email, password });
  otherSession = client();
  await otherSession.signInEmail({ email, password });
  const model = { vendor: "openai", model: "duckbot-echo" } as const;
  await api.setModelSlots({ main: { model, effort: "medium" }, background: null, backup: null });
  await api.saveSecret({
    name: "OPENAI_API_KEY",
    kind: "model-key",
    vendor: "openai",
    binding: { host: "api.openai.com", header: "authorization", scheme: "Bearer " },
    value: "sample-openai-key-0001",
  });
  await api.applyOnboarding({ action: "skip" });
  b = openBrowser(SESSION);
  b.open(`${servers.webUrl}/sign-in`);
  b.waitText("Sign in to Duck Bot", 90_000);
  b.fill("input[type=email]", email);
  b.fill("input[type=password]", password);
  b.clickButton("Sign in");
  b.waitFor(`!location.pathname.startsWith("/sign-in")`, 60_000);
}, 180_000);
beforeEach(() => {
  servers.fake.state.oauth.page = true;
});
afterAll(() => {
  b?.close();
  servers?.stop();
});

it("signs in, returns, and shows the tool review; the token stays out of the page, the logs and the disk", async () => {
  await openVendorPage("Records");
  await press("Allow");
  await shows("delete_record");
  expect(await address()).toContain("mcp=mcp_");
  // The code does not stay in the address.
  expect(await address()).not.toContain("code=");
  await agent("tab", "t1");
  await shows("delete_record");
  expect(await text()).not.toMatch(TOKENS);

  const [server] = await api.listMcpServers();
  expect(server).toMatchObject({ name: "Records", status: "connected", signedIn: true });
  await api.confirmMcpTools(server!.id, { tools: [{ name: "lookup", actionClass: "read" }] });
  expect(servers.fake.state.oauth.tokens.size).toBe(1);
  expect(JSON.stringify(await api.listMcpServers())).not.toMatch(TOKENS);
  // The check can find plain text: the name of the server is not a secret.
  expect(disk()).toContain("Records");
  expect(disk()).not.toMatch(TOKENS);
  expect(servers.logs()).not.toMatch(TOKENS);
  await api.removeMcpServer(server!.id);
});

it("`Back` during `Connecting` stops the sign-in, and the vendor page can then save nothing", async () => {
  await openVendorPage("Records");
  await agent("tab", "t1");
  await shows("Connecting…");
  await press("Back");
  await until(async () => !(await address()).includes("add=mcp"), "Back");
  expect(await text()).not.toContain("Discard your changes?");
  await new Promise((r) => setTimeout(r, 1_000));
  await toTab("/as/authorize");
  await press("Allow");
  await shows("The sign-in did not finish");
  expect(await api.listMcpServers()).toEqual([]);
});

it("a different session cannot finish a sign-in, and an app finishes its own one time", async () => {
  servers.fake.state.oauth.page = false;
  const vendor = async (signIn: "web" | "app") => {
    const page = (await api.addMcpServer({ name: "Records", url: url(), signIn })) as McpSignIn;
    const res = await fetch(page.authorizationUrl, { redirect: "manual" });
    return res.headers.get("location")!;
  };
  // A browser with no session.
  const web = await vendor("web");
  const noSession = await fetch(web, { redirect: "manual" });
  expect(noSession.headers.get("location")).toBe("/mcp/signed-in#failed");
  // The browser is signed in as the same User, but it did not start this sign-in.
  await agent("tab", "t1");
  await agent("open", web);
  await shows("The sign-in did not finish");
  expect(await api.listMcpServers()).toEqual([]);

  // Desktop: the callback in the system browser only gives the answer to the app.
  const handover = await fetch(await vendor("app"), { redirect: "manual" });
  const [page, fragment] = handover.headers.get("location")!.split("#");
  expect(page).toBe("/mcp/signed-in");
  const answer = Object.fromEntries(new URLSearchParams(fragment)) as { state: string; code: string; iss: string };
  await expect(otherSession.finishMcpSignIn(answer)).rejects.toMatchObject({ status: 403 });
  expect(await api.listMcpServers()).toEqual([]);
  expect(await api.finishMcpSignIn(answer)).toMatchObject({ status: "connected" });
  await expect(api.finishMcpSignIn(answer)).rejects.toMatchObject({ status: 403 });
  expect(await api.listMcpServers()).toHaveLength(1);
});

it("gives the client document without a session", async () => {
  const id = `${servers.webUrl}/api/mcp/client-metadata`;
  expect(await (await fetch(id)).json()).toMatchObject({
    client_id: id,
    redirect_uris: [`${servers.webUrl}/api/mcp/callback`],
  });
});

it("keeps a connection alive, signs in again without a new review, and ends the sign-in at the vendor", async () => {
  for (const old of await api.listMcpServers()) await api.removeMcpServer(old.id);
  const { oauth } = servers.fake.state;
  await openVendorPage("Ledger");
  await press("Allow");
  await shows("delete_record");
  const { id } = (await api.listMcpServers())[0]!;
  await api.confirmMcpTools(id, { tools: [{ name: "lookup", actionClass: "read" }] });
  const lookup = async () => {
    const [server] = await api.listMcpServers();
    return {
      id: server?.id,
      status: server?.status,
      lookup: server?.tools.find((t) => t.name === "lookup")?.actionClass,
    };
  };

  // The vendor ends the access token: Duck Bot gets a new one, and the User sees nothing.
  oauth.tokens.clear();
  expect(await api.refreshMcpServer(id)).toMatchObject({ status: "connected" });
  expect(oauth.refreshes).toBe(1);

  // The vendor ends the sign-in.
  oauth.tokens.clear();
  oauth.refreshTokens.clear();
  expect(await api.refreshMcpServer(id)).toMatchObject({ status: "needs-sign-in" });
  await agent("tab", "t1");
  await agent("open", `${servers.webUrl}/chat/${BOT}?settings=apps&show=connected`);
  await press("Sign in to Ledger");
  await shows("Sign in again");
  await press("Sign in");
  await shows("Sign in to Ledger");
  await press("Sign in");
  await toTab("/as/authorize");
  await shows("Vendor sign-in");
  await press("Allow");
  await until(async () => (await lookup()).status === "connected", "connected again");
  expect(await lookup()).toEqual({ id, status: "connected", lookup: "read" });

  const tokens = [...oauth.tokens, ...oauth.refreshTokens];
  expect(tokens).toHaveLength(2);
  await agent("tab", "t1");
  await until(async () => /\bConnected\b/.test(await text()) && !(await text()).includes("Sign in again"), "Connected");
  await press("Disconnect");
  await shows("Remove Ledger?");
  await press("Remove");
  await until(async () => (await api.listMcpServers()).length === 0, "Disconnect");
  await until(async () => tokens.every((t) => oauth.revoked.includes(t)), "revoked");
  expect(disk()).not.toMatch(TOKENS);
  expect(servers.logs()).not.toMatch(TOKENS);
});

/** Send a chat message to the Echo Model, and wait for this status of the Run. */
async function run(text: string, status: TurnState["status"]): Promise<void> {
  const { ticket } = await api.wsTicket(BOT);
  const socket = new WebSocket(api.chatSocketUrl(BOT, ticket));
  await new Promise<void>((resolve, reject) => {
    socket.on("open", () => resolve());
    socket.on("error", reject);
  });
  const id = crypto.randomUUID();
  const runId = `run_${id}`;
  const messages = [{ id: `msg_${id}`, role: "user", content: text, parts: [{ type: "text", content: text }] }];
  socket.send(
    JSON.stringify({ threadId: "main", runId, messages, tools: [], context: [], state: {}, forwardedProps: {} }),
  );
  await until(
    async () => (await api.listTurns(BOT)).some((t) => t.runId === runId && t.status === status),
    `${text} ${status}`,
  );
  socket.close();
}

it.each([
  ["notion", "Notion"],
  ["linear", "Linear"],
])("connects %s from the catalog without a Composio Key: read, approved write, `Disconnect`", async (app, name) => {
  for (const old of await api.listMcpServers()) await api.removeMcpServer(old.id);
  const { oauth, mcpCalls } = servers.fake.state;
  oauth.tools = { create_record: { description: "Create a record", annotations: { readOnlyHint: false } } };
  expect((await api.listApps()).configured).toBe(false);

  await agent("tab", "t1");
  await agent("open", `${servers.webUrl}/chat/${BOT}?settings=apps&q=${app}`);
  await press(`Connect ${name}`);
  await shows(`${name} MCP server`);
  await press(`Connect ${name}`);
  await shows(`Sign in to ${name}`);
  expect(await text()).not.toContain("Save and continue");
  await press("Sign in");
  await toTab("/as/authorize");
  await shows("Vendor sign-in");
  await press("Allow");
  await shows("create_record");
  await agent("tab", "t1");
  await shows("create_record");

  const [server] = await api.listMcpServers();
  expect(server).toMatchObject({ app, name, status: "connected", url: `${servers.fakeUrl}/${app}/mcp` });
  await api.confirmMcpTools(server!.id, {
    tools: [
      { name: "lookup", actionClass: "read" },
      { name: "create_record", actionClass: "write" },
    ],
  });
  await agent("open", `${servers.webUrl}/chat/${BOT}?settings=apps&app=${app}`);
  await shows("What it can do");
  await shows("create_record");
  await shows("To review");

  await api.updatePolicy(BOT, { preset: "ask-for-changes" });
  const called = (tool: string) => mcpCalls.filter((c) => c.path === `/${app}/mcp` && c.name === tool).length;
  const use = (tool: string) =>
    `/tool use_mcp_tool ${JSON.stringify({ tool: `mcp_${app}_${server!.id.slice(4, 12)}_${tool}`, arguments: {} })}`;
  await run(use("lookup"), "done");
  expect(called("lookup")).toBe(1);
  await run(use("create_record"), "waiting");
  const [approval] = await api.listApprovals(BOT, "pending");
  expect(approval).toMatchObject({ actionClass: "write", summary: `${name}: create_record` });
  expect(called("create_record")).toBe(0);
  await api.resolveApproval(BOT, approval!.id, { approved: true });
  await until(async () => called("create_record") === 1, "approved write");

  await press(`${name} account options`);
  await press("Disconnect");
  await shows(`Disconnect ${name} account?`);
  await press("Disconnect");
  await until(async () => (await api.listMcpServers()).length === 0, "Disconnect");
  await until(async () => oauth.tokens.size + oauth.refreshTokens.size === 0, "revoked");
  oauth.tools = {};
  expect(servers.logs()).not.toMatch(TOKENS);
  expect(disk()).not.toMatch(TOKENS);

  // Desktop: the app finishes the sign-in that started in the system browser.
  oauth.page = false;
  const page = (await api.addMcpServer({ app, signIn: "app" })) as McpSignIn;
  const back = await fetch(page.authorizationUrl, { redirect: "manual" });
  const handover = await fetch(back.headers.get("location")!, { redirect: "manual" });
  const answer = Object.fromEntries(new URLSearchParams(handover.headers.get("location")!.split("#")[1]));
  expect(await api.finishMcpSignIn(answer as { state: string; code: string; iss: string })).toMatchObject({
    status: "connected",
  });
  expect(await api.listMcpServers()).toMatchObject([{ app, status: "connected" }]);
});

it("connects two accounts of one App: names, separate sign-ins and tools, and a call to the selected one (#238)", async () => {
  for (const old of await api.listMcpServers()) await api.removeMcpServer(old.id);
  const { oauth, mcpCalls } = servers.fake.state;
  mcpCalls.length = 0;
  const waiting = (toolName: string) => async () =>
    (await api.listApprovals(BOT, "pending")).find((a) => a.toolName === toolName);
  const allow = async (account: { sub: string; email: string }) => {
    oauth.account = account;
    await shows("Sign in to Notion");
    await press("Sign in");
    await toTab("/as/authorize");
    await shows("Vendor sign-in");
    await press("Allow");
    // The tab of the vendor returns to Duck Bot.
    await until(async () => !(await address()).includes("/as/authorize"), "return");
    await agent("tab", "t1");
  };
  const page = `${servers.webUrl}/chat/${BOT}?settings=apps&app=notion`;
  await agent("tab", "t1");
  await agent("open", page);
  await press("Connect Notion");
  await allow({ sub: "sub-work", email: "work@example.com" });
  await until(async () => (await address()).includes("mcp=mcp_"), "review of the first account");
  const first = (await api.listMcpServers())[0]!;
  await api.renameAppAccount("notion", first.account!.id, { name: "Work" });
  await api.confirmMcpTools(first.id, { tools: [{ name: "lookup", actionClass: "read" }] });

  await agent("open", page);
  await shows("1 of 5");
  // Wait for the reviewed account and the Bot list before the pointer click.
  await shows("Review tools");
  await shows("Which tasks are late in Notion?");
  await until(
    () =>
      js<boolean>(
        'Array.from(document.querySelectorAll("button:enabled")).some((button) => button.innerText.trim() === "Try in chat")',
      ),
    "Notion ready for chat",
  );
  await press("Add account");
  await allow({ sub: "sub-home", email: "home@example.com" });
  await shows("Name this account");
  await shows("home@example.com is connected.");
  await agent("fill", "#account-name", "Personal");
  await press("Save");
  await until(async () => (await address()).includes("mcp=mcp_"), "review of the second account");
  const second = (await api.listMcpServers()).find((s) => s.id !== first.id)!;
  expect(await address()).toContain(`mcp=${second.id}`);
  expect(second.account).toMatchObject({ name: "Personal", identity: "home@example.com", onForBots: false });
  // A confirmation of the first account does not count for the second one.
  expect(second.tools.find((t) => t.name === "lookup")?.actionClass).toBeNull();
  await api.confirmMcpTools(second.id, { tools: [{ name: "lookup", actionClass: "read" }] });
  await api.updateBotSettings(BOT, { appAccountChoices: { [second.id]: true } });
  await agent("open", page);
  await shows("2 of 5");

  // Both accounts have a tool with this name. The request names no account, so the Bot asks.
  const lookup = (id: string) =>
    `/tool use_mcp_tool ${JSON.stringify({ tool: `mcp_notion_${id.slice(4, 12)}_lookup`, arguments: {} })}`;
  const choose = async (id: string, account: string) => {
    const before = mcpCalls.length;
    await run(lookup(id), "waiting");
    await until(waiting("choose_app_account"), "Which account?");
    expect(mcpCalls).toHaveLength(before);
    await api.resolveApproval(BOT, (await waiting("choose_app_account")())!.id, { approved: true, account });
    await until(async () => mcpCalls.length > before, "call");
    await until(async () => (await api.listTurns(BOT)).every((t) => t.status !== "working"), "end of the Run");
    return mcpCalls.slice(before).map((c) => c.account);
  };
  expect(await choose(second.id, second.account!.id)).toEqual(["sub-home"]);
  expect(await choose(first.id, first.account!.id)).toEqual(["sub-work"]);

  // The vendor ends the sign-in of one account. The other one continues to work.
  const ofHome = [...oauth.grants].filter(([, grant]) => grant.sub === "sub-home").map(([token]) => token);
  for (const token of ofHome) for (const list of [oauth.tokens, oauth.refreshTokens]) list.delete(token);
  expect(await api.refreshMcpServer(second.id)).toMatchObject({ status: "needs-sign-in" });
  expect(await api.refreshMcpServer(first.id)).toMatchObject({ status: "connected" });
  await agent("open", page);
  await shows("Sign in again");
  expect(await js<number>(`document.querySelectorAll('[aria-label^="Sign in to Notion as"]').length`)).toBe(1);

  await press("Personal options");
  await press("Disconnect");
  await shows("Disconnect Personal?");
  await shows("Work stays connected.");
  await press("Disconnect");
  await until(async () => (await api.listMcpServers()).length === 1, "Disconnect");
  expect(await api.listMcpServers()).toMatchObject([{ id: first.id, status: "connected", account: { name: "Work" } }]);
  expect(disk()).not.toMatch(TOKENS);
  // An address of an account is never in a log.
  expect(servers.logs()).not.toMatch(/sample-mcp-(access|refresh)-token|(work|home)@example\.com/);
  oauth.account = null;
  await api.removeMcpServer(first.id);
});

it("asks for the key of the User, refuses a wrong one at the field, and shows the tools before a Bot can use one", async () => {
  for (const old of await api.listMcpServers()) await api.removeMcpServer(old.id);
  await agent("tab", "t1");
  await agent("open", `${servers.webUrl}/chat/${BOT}?settings=apps&app=context7`);
  await shows("You see each tool after you connect.");
  expect(await text()).not.toContain("Through Composio");
  await press("Connect Context7");
  await until(() => js<boolean>(`!!document.querySelector("#service-key")`), "key field");
  await agent("fill", "#service-key", "sample-wrong-key-e2e");
  await agent("press", "Enter");
  await shows("Context7 refused this key.");
  expect(await api.listMcpServers()).toEqual([]);
  await agent("fill", "#service-key", "sample-app-key-1");
  await agent("press", "Enter");
  await shows("create_report");
  expect(await address()).toContain("mcp=mcp_");
  const [server] = await api.listMcpServers();
  expect(server).toMatchObject({ app: "context7", status: "connected", signedIn: false });
  expect(server!.tools.map((t) => t.actionClass)).toEqual([null, null, null]);
  expect(await text()).not.toContain("sample-app-key-1");
  expect(servers.logs() + disk()).not.toMatch(/sample-(app|wrong)-key/);
  await api.removeMcpServer(server!.id);
});

it("asks for the client ID of the User, and keeps the secret out of the page, the logs and the disk", async () => {
  const { oauth } = servers.fake.state;
  const callback = `${servers.webUrl}/api/mcp/callback`;
  const client_secret = "sample-own-secret-e2e";
  oauth.clients.set("own-client-e2e", { redirect_uris: [callback], client_secret });
  oauth.metadata = {
    registration_endpoint: undefined,
    token_endpoint_auth_methods_supported: ["client_secret_basic"],
  };
  await agent("tab", "t1");
  await agent("open", `${servers.webUrl}/chat/${BOT}?settings=apps&add=mcp`);
  await until(() => js<boolean>(`!!document.querySelector("#mcp-name")`), "form");
  await agent("fill", "#mcp-name", "Archive");
  await agent("fill", "#mcp-url", url());
  await press("Connect");
  await shows("Archive needs a client ID");
  await shows(callback);
  await agent("fill", "#mcp-client-id", "own-client-e2e");
  await agent("fill", "#mcp-client-secret", client_secret);
  // The chat behind the dialog can also have a `Continue`.
  await agent("press", "Enter");
  await shows("Sign in to Archive");
  await press("Sign in");
  await toTab("/as/authorize");
  await shows("Vendor sign-in");
  await press("Allow");
  await shows("delete_record");
  await agent("tab", "t1");
  await shows("own-client-e2e");
  const [server] = await api.listMcpServers();
  expect(server).toMatchObject({ name: "Archive", status: "connected", clientId: "own-client-e2e" });
  oauth.metadata = {};
  expect(await js<string>("document.documentElement.outerHTML")).not.toContain(client_secret);
  expect(JSON.stringify(await api.listMcpServers())).not.toContain(client_secret);
  expect(disk()).toContain("own-client-e2e");
  expect(disk()).not.toContain(client_secret);
  expect(servers.logs()).not.toContain(client_secret);
});
