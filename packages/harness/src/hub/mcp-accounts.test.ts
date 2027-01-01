import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import type { McpServerInfo, McpSignIn } from "@duckbot/domain";
import type { HarnessEnv } from "../env";
import { DEV_VAULT_MASTER_KEY } from "../permissions/vault-crypto";
import { fakeDoStorage } from "../testing/do-sqlite";
import { createFakeServices } from "../testing/fake-services";
import { readMcpProblem } from "../mcp/problem";

/** More than one account of an App through its MCP server (#238), in the real `UserHub` with a fake vendor. */

vi.mock("../rpc", () => ({
  agentStub: async () => undefined,
}));
vi.mock("agents", () => ({
  Agent: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
}));
const { UserHub } = await import("./user-hub");

const ORIGIN = "https://mcp.vendor.org";
const START = {
  sessionId: "session_1",
  redirectUrl: "https://duck.vendor.org/api/mcp/callback",
  clientMetadataUrl: "https://duck.vendor.org/api/mcp/client-metadata",
};
const WORK = { sub: "vendor-user-1", email: "work@example.com" };
const PERSONAL = { sub: "vendor-user-2", email: "personal@example.com" };
const bot = { disabledApps: [], disabledMcpServers: [], appAccountChoices: {} };

let logs: string[] = [];
beforeEach(() => {
  logs = [];
  for (const level of ["log", "info", "warn", "error"] as const)
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void logs.push(args.map(String).join(" ")));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function world() {
  const fake = createFakeServices();
  const storage = fakeDoStorage();
  const { oauth } = fake.state;
  /** The token requests. A test can hold or change the answer. */
  const network = { answer: (request: Request) => fake.handle(request) };
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => network.answer(new Request(input, init)));
  class Hub extends UserHub {
    override keepAliveWhile = <T>(run: () => Promise<T>) => run();
    protected override mcpOAuthOptions() {
      return { resolveHost: async () => ["93.184.216.34"] };
    }
  }
  const hub = new Hub(
    { storage, waitUntil: () => undefined } as never,
    {
      ENVIRONMENT: "test",
      VAULT_MASTER_KEY: DEV_VAULT_MASTER_KEY,
      APP_MCP_BASE_URL: ORIGIN,
      COMPOSIO_API_URL: "https://composio.fake",
    } as unknown as HarnessEnv as never,
  );
  Object.assign(hub, { name: "user_1" });
  hub.onStart();
  const start = async (add = false, app = "notion") =>
    (await hub.addCustomMcpServer({ app, signIn: "web", ...(add ? { add } : {}) }, START)) as McpSignIn;
  /** The User allows it on the page of the vendor, with this account. */
  const allow = async (page: McpSignIn, account: typeof oauth.account = null) => {
    oauth.account = account;
    const res = await fake.handle(new Request(page.authorizationUrl));
    return Object.fromEntries(new URL(res.headers.get("location")!).searchParams);
  };
  const finish = (answer: object) => hub.finishMcpSignIn(answer, START.sessionId);
  const servers = () => hub.listCustomMcpServers();
  const server = async (id: string) => (await servers()).find((s) => s.id === id)!;
  const confirm = (id: string) => hub.confirmCustomMcpTools(id, { tools: [{ name: "lookup", actionClass: "read" }] });
  /** Connects one more account. Its tools are confirmed. */
  const connect = async (account: typeof oauth.account = null, app = "notion") => {
    const page = await start((await servers()).length > 0, app);
    expect(await finish(await allow(page, account))).toMatchObject({ status: "connected" });
    await confirm(page.id);
    return page.id;
  };
  const again = async (id: string, account: typeof oauth.account = null) =>
    finish(await allow((await hub.signInToMcpServer(id, { signIn: "web" }, START)) as McpSignIn, account));
  const lookup = (id: string) => hub.callCustomMcpTool(id, "lookup", {}, crypto.randomUUID());
  const accountsOf = async (app = "notion", settings: object = bot) =>
    (await hub.appAccountsOfBot({ app }, { ...bot, ...settings }))?.accounts.map((a) => a.id) ?? [];
  const saved = (id: string) => storage.db.prepare("SELECT * FROM mcp_servers WHERE id = ?").get(id)!;
  const calledBy = () => fake.state.mcpCalls.map((c) => c.account);
  const composio = async (app: string, input?: object) => {
    await hub.connectApp(app, input);
    await fake.fetch("https://composio.fake/__fake/composio/connect", {
      method: "POST",
      body: JSON.stringify({ toolkit: app, identity: `${crypto.randomUUID()}@example.com` }),
    });
    return hub.refreshApps();
  };
  const saveComposioKey = () =>
    hub.saveSecret({
      name: "COMPOSIO_API_KEY",
      kind: "composio-key",
      binding: { host: "composio.fake", header: "x-api-key", scheme: "" },
      value: "ck-fake-good-0001",
    });
  return {
    ...{ fake, storage, oauth, network, hub, start, allow, finish, servers, server, confirm, connect, again },
    ...{ lookup, accountsOf, saved, calledBy, composio, saveComposioKey },
  };
}
const FULL = "You have 5 Notion accounts. One App can have 5.";

it("connects two accounts of one App, each with its own encrypted tokens, tools and calls", async () => {
  const w = world();
  const work = await w.connect(WORK);
  const page = await w.start(true);
  await w.finish(await w.allow(page, PERSONAL));
  const personal = page.id;
  const [first, second] = await w.servers();
  expect(first).toMatchObject({ id: work, app: "notion", account: { identity: WORK.email, onForBots: true } });
  // Nothing comes from the first account: the User must confirm each tool, and turn the account on for a Bot.
  expect(second).toMatchObject({
    id: personal,
    app: "notion",
    account: { identity: PERSONAL.email, onForBots: false },
  });
  expect(second!.tools.map((t) => t.actionClass)).toEqual([null, null]);
  await expect(w.lookup(personal)).rejects.toThrow("not confirmed");
  await w.confirm(personal);
  await w.lookup(personal);
  await w.lookup(work);
  expect(w.calledBy()).toEqual([PERSONAL.sub, WORK.sub]);

  const tools = await w.hub.customMcpToolsForTurn();
  expect(new Set(tools.map((t) => t.toolName)).size).toBe(2);
  expect(tools.map((t) => [t.name, t.account, t.onForBots])).toEqual([
    ["lookup", WORK.email, true],
    ["lookup", PERSONAL.email, false],
  ]);
  expect(await w.accountsOf()).toEqual([first!.account!.id]);
  const all = await w.accountsOf("notion", { appAccountChoices: { [personal]: true } });
  expect(all).toEqual([first!.account!.id, second!.account!.id]);

  expect(w.saved(work).oauth).not.toBe(w.saved(personal).oauth);
  const disk = JSON.stringify([
    w.saved(work),
    w.saved(personal),
    w.storage.db.prepare("SELECT * FROM app_accounts").all(),
  ]);
  expect(disk).not.toMatch(/sample-mcp-|vendor-user-|e30\./);
  expect(logs.join()).not.toMatch(/sample-mcp-|vendor-user-|@example\.com/);
});

it("confirms and changes the tools of one account only", async () => {
  const w = world();
  const [work, personal] = [await w.connect(WORK), await w.connect(PERSONAL)];
  w.oauth.tools = { lookup: { description: "Another definition" } };
  await w.hub.refreshCustomMcpServer(personal);
  const classOf = async (id: string) => (await w.server(id)).tools.find((t) => t.name === "lookup")!.actionClass;
  expect([await classOf(work), await classOf(personal)]).toEqual(["read", null]);
});

it("a slow refresh of one account does not hold the other one, and its failure ends only this account", async () => {
  const w = world();
  const [work, personal] = [await w.connect(WORK), await w.connect(PERSONAL)];
  const before = w.saved(personal);
  // The access token of `work` ended.
  w.storage.db.prepare("UPDATE mcp_servers SET oauth_expires_at = 1 WHERE id = ?").run(work);
  let answer = () => {};
  const held = new Promise<void>((done) => (answer = done));
  w.network.answer = async (request) => {
    if (request.method !== "POST" || !request.url.endsWith("/as/token")) return w.fake.handle(request);
    await held;
    return Response.json({ error: "invalid_grant" }, { status: 400 });
  };
  const slow = w.lookup(work).catch((e: unknown) => e);
  expect(await w.lookup(personal)).toContain("record ok");
  answer();
  expect(readMcpProblem(await slow)?.problem).toMatchObject({
    server: work,
    // The Model reads this name, so it has no address from the vendor.
    name: "Notion",
    reason: "sign-in",
  });
  expect((await w.servers()).map((s) => s.status)).toEqual(["needs-sign-in", "connected"]);
  expect(await w.lookup(personal)).toContain("record ok");
  expect(w.saved(personal)).toEqual(before);
  expect(w.calledBy()).toEqual([PERSONAL.sub, PERSONAL.sub]);
});

it("a refresh of one account leaves the tokens of the other one, and a limit is for one account", async () => {
  const w = world();
  const [work, personal] = [await w.connect(WORK), await w.connect(PERSONAL)];
  const before = w.saved(personal);
  w.storage.db.prepare("UPDATE mcp_servers SET oauth_expires_at = 1 WHERE id = ?").run(work);
  await w.lookup(work);
  expect(w.oauth.refreshes).toBe(1);
  expect(w.saved(personal)).toEqual(before);
  w.oauth.callAnswer = { status: 429, headers: { "retry-after": "60" } };
  await expect(w.lookup(work)).rejects.toThrow("limit");
  w.oauth.callAnswer = null;
  await expect(w.lookup(work)).rejects.toThrow("limit");
  await w.lookup(personal);
  expect(w.calledBy()).toEqual([WORK.sub, PERSONAL.sub]);
});

it("does not mix two sign-ins of one App at the same time", async () => {
  const w = world();
  await w.connect();
  const [a, b] = await Promise.all([w.start(true), w.start(true)]);
  const [forA, forB] = [await w.allow(a, WORK), await w.allow(b, PERSONAL)];
  expect(forA.state).not.toBe(forB.state);
  // The code of one page does not work with the PKCE verifier of the other one.
  const c = await w.start(true);
  const forC = await w.allow(c, { sub: "vendor-user-3" });
  expect(await w.finish({ ...forC, code: forA.code })).toMatchObject({ status: "failed" });
  const codes = await w.allow(a, WORK);
  const done = await Promise.all([w.finish(forB), w.finish({ ...forA, code: codes.code })]);
  expect(done).toMatchObject([
    { id: b.id, status: "connected" },
    { id: a.id, status: "connected" },
  ]);
  for (const id of [a.id, b.id]) await w.confirm(id);
  await w.lookup(a.id);
  await w.lookup(b.id);
  expect(w.calledBy()).toEqual([WORK.sub, PERSONAL.sub]);
  // Each answer counts one time.
  await expect(w.finish(forB)).rejects.toThrow("not valid");
});

it("a failed or stopped sign-in changes no other account", async () => {
  const w = world();
  const work = await w.connect(WORK);
  const before = w.saved(work);
  const page = await w.start(true);
  const { state, iss } = await w.allow(page, PERSONAL);
  expect(await w.finish({ state, iss, error: "access_denied" })).toMatchObject({ status: "failed" });
  await w.hub.cancelMcpSignIn((await w.start(true)).id);
  expect(w.saved(work)).toEqual(before);
  expect(await w.servers()).toHaveLength(1);
});

it("counts the accounts of both paths, when a sign-in starts and when it ends", async () => {
  const w = world();
  await w.saveComposioKey();
  await w.composio("notion");
  await w.composio("notion", { add: true });
  await w.connect(WORK);
  await w.connect(PERSONAL);
  // Four accounts: both pages start, and only the first one that ends gets the last place.
  const [a, b] = [await w.start(true), await w.start(true)];
  expect(await w.finish(await w.allow(a, { sub: "vendor-user-3" }))).toMatchObject({ status: "connected" });
  expect(await w.finish(await w.allow(b, { sub: "vendor-user-4" }))).toEqual({
    id: b.id,
    status: "failed",
    problem: FULL,
  });
  await expect(w.start(true)).rejects.toThrow(FULL);
  await expect(w.hub.connectApp("notion", { add: true })).rejects.toThrow(FULL);
  expect(await w.servers()).toHaveLength(3);
  // A new sign-in to an account that is there needs no place.
  expect(await w.again(a.id, { sub: "vendor-user-3" })).toMatchObject({ status: "connected" });
  // Only the first account of the App is on for the Bots.
  expect(await w.accountsOf()).toEqual([(await w.hub.listApps())[0]!.accounts[0]!.id]);
});

it("the first Composio account of an App with an MCP account is off for the Bots", async () => {
  const w = world();
  await w.saveComposioKey();
  const work = await w.connect(WORK);
  expect(await w.composio("notion")).toMatchObject({ newlyConnected: [] });
  expect((await w.hub.listApps())[0]!.accounts).toMatchObject([{ status: "connected", onForBots: false }]);
  expect(await w.accountsOf()).toEqual([(await w.server(work)).account!.id]);
});

it("does not add the same account of the vendor two times", async () => {
  const w = world();
  const work = await w.connect(WORK);
  await w.hub.renameAppAccount("notion", (await w.server(work)).account!.id, { name: "Work" });
  const before = w.saved(work);
  const page = await w.start(true);
  const problem = "This Notion account is already connected as Work.";
  expect(await w.finish(await w.allow(page, WORK))).toEqual({ id: page.id, status: "failed", problem });
  expect(await w.hub.mcpSignInStatus(page.id)).toMatchObject({ status: "failed", problem });
  expect(w.saved(work)).toEqual(before);
  expect(await w.servers()).toHaveLength(1);
  // The end of these tokens at the vendor could also end the account that counts.
  expect(w.oauth.revoked).toEqual([]);
  expect(await w.lookup(work)).toContain("record ok");
});

it.each([
  ["another issuer", { iss: "https://other.vendor.org" }],
  ["another client", { aud: "client_of_somebody" }],
])("does not use an ID token of %s", async (_name, claims) => {
  const w = world();
  await w.connect({ ...WORK, ...claims });
  await w.connect({ ...WORK, ...claims });
  expect((await w.servers()).map((s) => s.account?.identity)).toEqual([null, null]);
});

it("without an identity from the vendor, each sign-in is an account of its own", async () => {
  const w = world();
  const [first, second] = [await w.connect(), await w.connect()];
  expect(first).not.toBe(second);
  // The User can tell them apart on each card.
  expect((await w.servers()).map((s) => s.account?.name)).toEqual([null, "Notion 2"]);
  // Nobody knows the account, so a new sign-in repairs the one that the User selected.
  expect(await w.again(first)).toEqual({ id: first, status: "connected", problem: null });
  expect(await w.servers()).toHaveLength(2);
});

it("a new sign-in with a different account becomes a new account, and the old one keeps its Bots", async () => {
  const w = world();
  const work = await w.connect(WORK);
  const before = { ...w.saved(work), updated_at: null };
  const answer = await w.again(work, PERSONAL);
  expect(answer).toMatchObject({
    id: work,
    status: "failed",
    problem: expect.stringContaining("added it as a new one"),
  });
  expect({ ...w.saved(work), updated_at: null }).toEqual(before);
  const [, added] = await w.servers();
  expect(added).toMatchObject({ status: "connected", account: { identity: PERSONAL.email, onForBots: false } });
  expect(added!.tools.map((t) => t.actionClass)).toEqual([null, null]);
  await w.confirm(added!.id);
  await w.lookup(added!.id);
  await w.lookup(work);
  expect(w.calledBy()).toEqual([PERSONAL.sub, WORK.sub]);
  // The other account is there now, so nothing changes.
  expect(await w.again(work, PERSONAL)).toMatchObject({
    status: "failed",
    problem: "This Notion account is already connected.",
  });
  expect(await w.servers()).toHaveLength(2);
});

it("an older app that sends no `add` cannot connect a second account", async () => {
  const w = world();
  await w.connect(WORK);
  await expect(w.start()).rejects.toThrow("Notion is already connected.");
});

it("names are unique over both paths", async () => {
  const w = world();
  await w.saveComposioKey();
  await w.composio("notion");
  const id = (await w.server(await w.connect(WORK))).account!.id;
  const [composio] = (await w.hub.listApps())[0]!.accounts;
  await w.hub.renameAppAccount("notion", composio!.id, { name: "Work" });
  await expect(w.hub.renameAppAccount("notion", id, { name: "work" })).rejects.toThrow("has this name");
  await w.hub.renameAppAccount("notion", id, { name: "Personal" });
  expect((await w.servers())[0]!.account?.name).toBe("Personal");
});

it("`Disconnect` ends one account in two steps, and the other one continues to work", async () => {
  const w = world();
  const [work, personal] = [await w.connect(WORK), await w.connect(PERSONAL)];
  const { id } = (await w.server(personal)).account!;
  await w.hub.endAppAccount("notion", id);
  expect(w.saved(personal)).toMatchObject({ oauth: null, status: "needs-sign-in" });
  await vi.waitFor(() => expect(w.oauth.revoked).toHaveLength(2));
  // The record stays until its Routines pause. The User can also sign in again after a stop here.
  expect(await w.server(personal)).toMatchObject({ status: "needs-sign-in", signedIn: true, account: { id } });
  await expect(w.lookup(personal)).rejects.toThrow();
  expect(await w.again(personal, PERSONAL)).toMatchObject({ status: "connected" });
  await w.lookup(personal);
  await w.hub.endAppAccount("notion", id);
  await w.hub.removeAppAccount("notion", id);
  expect((await w.servers()).map((s) => s.id)).toEqual([work]);
  await w.lookup(work);
  expect(w.calledBy()).toEqual([PERSONAL.sub, WORK.sub]);
});

it("`Disconnect` during a refresh ends the new tokens too, and the account does not come back", async () => {
  const w = world();
  await w.connect(WORK);
  const personal = await w.connect(PERSONAL);
  const { id } = (await w.server(personal)).account!;
  const hold = (path: string) => {
    let go = () => {};
    let sent = () => {};
    const isSent = new Promise<void>((done) => (sent = done));
    const held = new Promise<void>((done) => (go = done));
    w.network.answer = async (request) => {
      if (request.method !== "POST" || !request.url.endsWith(path)) return w.fake.handle(request);
      const res = await w.fake.handle(request);
      sent();
      await held;
      return res;
    };
    return { isSent, go };
  };
  // The tool list loads.
  const list = hold("/mcp");
  const slowList = w.hub.refreshCustomMcpServer(personal);
  await list.isSent;
  await w.hub.endAppAccount("notion", id);
  list.go();
  expect(await slowList).toMatchObject({ status: "needs-sign-in" });
  expect(await w.again(personal, PERSONAL)).toMatchObject({ status: "connected" });

  // The vendor makes new tokens.
  w.storage.db.prepare("UPDATE mcp_servers SET oauth_expires_at = 1 WHERE id = ?").run(personal);
  const token = hold("/as/token");
  const slow = w.lookup(personal).catch((e: unknown) => e);
  await token.isSent;
  const made = [...w.oauth.tokens, ...w.oauth.refreshTokens].filter((t) => w.oauth.grants.get(t)?.sub === PERSONAL.sub);
  expect(made.length).toBeGreaterThan(0);
  await w.hub.endAppAccount("notion", id);
  token.go();
  expect(await slow).toBeInstanceOf(Error);
  await vi.waitFor(() => expect(w.oauth.revoked).toEqual(expect.arrayContaining(made)));
  expect(w.saved(personal)).toMatchObject({ oauth: null, status: "needs-sign-in" });
});

it("a connection from before #238 is the first account, with its switches and Action Classes", async () => {
  const w = world();
  const work = await w.connect(WORK);
  const [server, account] = [w.saved(work), (await w.server(work)).account!];
  // The data of the version before `0021_mcp_accounts`, which had no identity.
  w.storage.db.exec(`ALTER TABLE app_accounts DROP COLUMN vendor_subject; UPDATE app_accounts SET identity = NULL;
    DELETE FROM __duckbot_migrations WHERE tag = '0021_mcp_accounts'`);
  w.hub.onStart();
  expect(w.saved(work)).toEqual(server);
  expect(await w.server(work)).toMatchObject({
    status: "connected",
    account: { ...account, identity: null, onForBots: true },
  });
  expect(await w.accountsOf()).toEqual([account.id]);
  expect(await w.accountsOf("notion", { disabledMcpServers: [work] })).toEqual([]);
  expect(await w.lookup(work)).toContain("record ok");
  expect(w.oauth.tokenRequests).toBe(1);
  // The saved tokens still say who signed in, also after a refresh without a new ID token.
  w.network.answer = async (request) => {
    const res = await w.fake.handle(request);
    if (request.method !== "POST" || !request.url.endsWith("/as/token")) return res;
    const { id_token: _old, ...tokens } = (await res.json()) as { id_token?: string };
    return Response.json(tokens, { status: res.status });
  };
  w.storage.db.prepare("UPDATE mcp_servers SET oauth_expires_at = 1 WHERE id = ?").run(work);
  await w.lookup(work);
  expect(w.oauth.refreshes).toBe(1);
  w.network.answer = (request) => w.fake.handle(request);
  const page = await w.start(true);
  expect(await w.finish(await w.allow(page, WORK))).toMatchObject({
    status: "failed",
    problem: "This Notion account is already connected.",
  });
  await w.connect(PERSONAL);
  expect((await w.servers()).map((s) => s.account?.onForBots)).toEqual([true, false]);
});

it("refuses a key when another account takes the last place during its check", async () => {
  const w = world();
  await w.saveComposioKey();
  for (let i = 0; i < 4; i += 1) await w.composio("exa", i ? { add: true } : undefined);
  w.network.answer = async (request) => {
    w.network.answer = (next) => w.fake.handle(next);
    await w.composio("exa", { add: true });
    return w.fake.handle(request);
  };
  const key = { value: "sample-app-key-1" };
  await expect(w.hub.addCustomMcpServer({ app: "exa", signIn: "web", key, add: true }, START)).rejects.toThrow(
    "You have 5 Exa accounts",
  );
  expect(await w.servers()).toEqual([]);
});

it("connects two keys of one App, and changes the key of the selected account", async () => {
  const w = world();
  w.fake.state.appKeys.add("sample-app-key-3");
  const add = (value: string, input: object = {}) =>
    w.hub.addCustomMcpServer({ app: "exa", signIn: "web", key: { value }, ...input }, START) as Promise<McpServerInfo>;
  const first = await add("sample-app-key-1");
  await expect(add("sample-app-key-1", { add: true })).rejects.toThrow("This Exa account is already connected.");
  const second = await add("sample-app-key-2", { add: true });
  expect([first, second].map((s) => [s.authSecretName, s.account?.onForBots])).toEqual([
    [first.authSecretName, true],
    [`${first.authSecretName}_2`, false],
  ]);
  await expect(add("sample-app-key-3")).rejects.toThrow("more than one account");
  await expect(add("sample-app-key-1", { server: second.id })).rejects.toThrow("already connected");
  await expect(add("sample-app-key-3", { server: "mcp_gone" })).rejects.toThrow("not there any more");
  expect(await add("sample-app-key-3", { server: second.id })).toMatchObject({
    id: second.id,
    authSecretName: second.authSecretName,
  });
  expect((await w.server(first.id)).updatedAt).toBe(first.updatedAt);
  // The same new key at the same time is one account.
  await w.hub.removeCustomMcpServer(second.id);
  const both = await Promise.allSettled([1, 2].map(() => add("sample-app-key-2", { add: true })));
  expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
});
