import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import type { McpServerInfo, McpSignIn } from "@duckbot/domain";
import type { HarnessEnv } from "../env";
import { DEV_VAULT_MASTER_KEY } from "../permissions/vault-crypto";
import { fakeDoStorage } from "../testing/do-sqlite";
import { createFakeServices } from "../testing/fake-services";

/**
 * Sign-in to an MCP server (#199) in the real `UserHub`, against a fake OAuth and MCP server. Each test
 * names the attack or the failure that it covers.
 */

vi.mock("agents", () => ({
  getAgentByName: async () => undefined,
  Agent: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
}));
const { UserHub } = await import("./user-hub");

const ORIGIN = "https://mcp.vendor.org";
const APP = "https://duck.vendor.org";
const START = {
  sessionId: "session_1",
  redirectUrl: `${APP}/api/mcp/callback`,
  clientMetadataUrl: `${APP}/api/mcp/client-metadata`,
};
const INPUT = { name: "Records", url: `${ORIGIN}/signin/mcp`, signIn: "web" };
const HOSTS: Record<string, string[]> = { "mcp.vendor.org": ["93.184.216.34"], "inside.vendor.org": ["10.0.0.7"] };

let logs: string[] = [];

function world(user = "user_1", fake = createFakeServices()) {
  const sent: Array<{ url: string; authorization: string | null; body: string }> = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const request = new Request(input, init);
    const body = await request.clone().text();
    sent.push({ url: request.url, authorization: request.headers.get("authorization"), body });
    return fake.handle(request);
  });
  const storage = fakeDoStorage();
  class Hub extends UserHub {
    override keepAliveWhile = <T>(run: () => Promise<T>) => run();
    protected override mcpOAuthOptions() {
      return { resolveHost: async (host: string) => HOSTS[host] ?? ["93.184.216.35"] };
    }
  }
  const hub = new Hub(
    { storage, waitUntil: () => undefined } as never,
    { ENVIRONMENT: "test", VAULT_MASTER_KEY: DEV_VAULT_MASTER_KEY } as unknown as HarnessEnv as never,
  );
  Object.assign(hub, { name: user });
  hub.onStart();
  const start = async (surface = "web") =>
    (await hub.addCustomMcpServer({ ...INPUT, signIn: surface }, START)) as McpSignIn;
  /** The User allows it on the page of the vendor. */
  const allow = async (signIn: McpSignIn) => {
    const res = await fake.handle(new Request(signIn.authorizationUrl));
    const back = new URL(res.headers.get("location")!);
    expect(back.origin + back.pathname).toBe(START.redirectUrl);
    return Object.fromEntries(back.searchParams) as { state: string; code: string; iss: string };
  };
  const finish = (answer: object, session = START.sessionId) => hub.finishMcpSignIn(answer, session);
  const connect = async () => {
    const signIn = await start();
    expect(await finish(await allow(signIn))).toEqual({ id: signIn.id, status: "connected", problem: null });
    return signIn.id;
  };
  /** Every row of every table, as it is on the disk. */
  const disk = () => {
    const tables = storage.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{
      name: string;
    }>;
    return JSON.stringify(tables.map((t) => storage.db.prepare(`SELECT * FROM "${t.name}"`).all()));
  };
  return { fake, hub, sent, start, allow, finish, connect, disk, oauth: fake.state.oauth };
}
const refused = "[forbidden] This sign-in link is not valid. Start again.";
const noConnection = async (w: ReturnType<typeof world>) => expect(await w.hub.listCustomMcpServers()).toEqual([]);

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

it("signs in, saves the server only after the callback, and lists its tools for the review", async () => {
  const w = world();
  const signIn = await w.start();
  await noConnection(w);
  expect(await w.hub.mcpSignInStatus(signIn.id)).toMatchObject({ status: "waiting" });
  await w.finish(await w.allow(signIn));
  const [server] = await w.hub.listCustomMcpServers();
  expect(server).toMatchObject({ id: signIn.id, name: "Records", status: "connected", signedIn: true });
  expect(server!.tools.map((t) => [t.name, t.actionClass])).toEqual([
    ["lookup", null],
    ["delete_record", null],
  ]);
  expect(await w.hub.mcpSignInStatus(signIn.id)).toMatchObject({ status: "connected" });
  await w.hub.confirmCustomMcpTools(signIn.id, { tools: [{ name: "lookup", actionClass: "read" }] });
  // The fake repeats the token in its answer.
  expect(await w.hub.callCustomMcpTool(signIn.id, "lookup", {}, "c1")).toBe("record ok (auth Bearer [secret])");
});

it("saves a server that needs OAuth as before when the Surface cannot sign in", async () => {
  const w = world();
  expect(await w.hub.addCustomMcpServer({ ...INPUT, signIn: undefined }, START)).toMatchObject({
    status: "needs-sign-in",
  });
  // A server with a key and no sign-in data also stays as before.
  w.fake.state.mcpAuth = "sample-key";
  expect(await w.hub.addCustomMcpServer({ ...INPUT, url: `${ORIGIN}/mcp` }, START)).toMatchObject({
    status: "needs-sign-in",
    signedIn: false,
  });
});

it("registers with the hosted document first, then automatically, and says when both are not possible", async () => {
  const w = world();
  w.oauth.metadata = { client_id_metadata_document_supported: true };
  const clientOf = (s: McpSignIn) => new URL(s.authorizationUrl).searchParams.get("client_id");
  const hosted = await w.start();
  expect(clientOf(hosted)).toBe(START.clientMetadataUrl);
  expect(w.oauth.clients.size).toBe(0);
  expect(await w.finish(await w.allow(hosted))).toMatchObject({ status: "connected" });

  // A document on an address that is not public is of no use to the server.
  const local = { ...START, clientMetadataUrl: "http://localhost:3000/api/mcp/client-metadata" };
  expect(clientOf((await w.hub.addCustomMcpServer(INPUT, local)) as McpSignIn)).toBe("client_1");
  w.oauth.metadata = {};
  expect(clientOf(await w.start())).toBe("client_2");

  const needsId = "[conflict] This server needs a client ID. Duck Bot cannot register itself there.";
  w.oauth.register = false;
  await expect(w.start()).rejects.toThrow(needsId);
  w.oauth.metadata = { registration_endpoint: undefined };
  await expect(w.start()).rejects.toThrow(needsId);
});

it("uses a client secret when the server gives one", async () => {
  const w = world();
  w.oauth.metadata = { token_endpoint_auth_methods_supported: ["client_secret_basic"] };
  await w.connect();
  expect(w.disk()).not.toContain("sample-client-secret");
});

it.each([
  ["an incorrect state", (a: { state: string }) => ({ ...a, state: a.state.slice(0, -4) + "AAAA" })],
  [
    "a state of a sign-in that does not exist",
    (a: { state: string }) => ({
      ...a,
      state: a.state.replace(/\.[0-9a-f]{8}/, ".00000000"),
    }),
  ],
])("refuses %s, and the correct callback still works", async (_name, change) => {
  const w = world();
  const answer = await w.allow(await w.start());
  await expect(w.finish(change(answer))).rejects.toThrow(refused);
  await noConnection(w);
  expect(w.oauth.tokenRequests).toBe(0);
  expect(await w.finish(answer)).toMatchObject({ status: "connected" });
});

it("refuses a state that is not a state", async () => {
  await expect(world().finish({ state: "x", code: "y" })).rejects.toThrow("[bad_request] Invalid request");
});

it("refuses an expired state", async () => {
  const w = world();
  const signIn = await w.start();
  const answer = await w.allow(signIn);
  vi.useFakeTimers({ now: Date.now() + 10 * 60_000, toFake: ["Date"] });
  await expect(w.finish(answer)).rejects.toThrow(refused);
  expect(w.disk()).toContain('"status":"waiting"');
  expect(await w.hub.mcpSignInStatus(signIn.id)).toMatchObject({ status: "failed" });
  // Its sealed values go too.
  expect(w.disk()).not.toContain('"status":"waiting"');
  await noConnection(w);
});

it("uses a state one time, also for two callbacks in the same moment", async () => {
  const w = world();
  const answer = await w.allow(await w.start());
  const results = await Promise.allSettled([w.finish(answer), w.finish(answer)]);
  expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  await expect(w.finish(answer)).rejects.toThrow(refused);
  expect(w.oauth.tokenRequests).toBe(1);
  expect(await w.hub.listCustomMcpServers()).toHaveLength(1);
});

it("refuses the callback of a different browser session and of a different User", async () => {
  const w = world();
  const answer = await w.allow(await w.start());
  await expect(w.finish(answer, "session_2")).rejects.toThrow(refused);
  await noConnection(w);
  const other = world("user_2", w.fake);
  await expect(other.finish(answer)).rejects.toThrow(refused);
  await noConnection(other);
  expect(w.oauth.tokenRequests).toBe(0);
});

it("does not accept an answer of a different authorization server (mix-up), and does not send it the code", async () => {
  for (const iss of ["https://other.vendor.org", undefined]) {
    const w = world();
    const signIn = await w.start();
    const answer = await w.allow(signIn);
    expect(await w.finish({ ...answer, iss })).toMatchObject({ status: "failed" });
    expect(w.oauth.tokenRequests).toBe(0);
    await noConnection(w);
    // The code and the state are used.
    await expect(w.finish(answer)).rejects.toThrow(refused);
  }
});

it.each([
  ["the metadata of a different issuer", { metadata: { issuer: "https://other.vendor.org" } }],
  ["a token for a different server", { resource: { resource: "https://other.vendor.org/mcp" } }],
])("refuses %s", async (_name, change) => {
  const w = world();
  Object.assign(w.oauth, change);
  await expect(w.start()).rejects.toThrow("[conflict] The sign-in data of this server does not match its address.");
  await noConnection(w);
});

it.each([[["plain"]], [undefined]])("stops when the server does not say that it has S256 (%s)", async (methods) => {
  const w = world();
  w.oauth.metadata = { code_challenge_methods_supported: methods };
  await expect(w.start()).rejects.toThrow("does not support a safe sign-in (PKCE with S256)");
  expect(w.oauth.clients.size).toBe(0);
});

const UNSAFE = "has an address that is not a public HTTPS address";
it.each([
  ["http://mcp.vendor.org/as"],
  ["https://127.0.0.1/as"],
  ["https://169.254.169.254/as"],
  ["https://[::1]/as"],
  ["https://localhost/as"],
  ["https://printer.local/as"],
  // A public name with a private address.
  ["https://inside.vendor.org/as"],
])("refuses %s everywhere in the sign-in data", async (address) => {
  for (const field of ["authorization_endpoint", "token_endpoint", "registration_endpoint"]) {
    const w = world();
    w.oauth.metadata = { [field]: address };
    await expect(w.start(), field).rejects.toThrow(UNSAFE);
    expect(w.sent.some((s) => s.url.startsWith(address))).toBe(false);
  }
  const w = world();
  w.oauth.resource = { authorization_servers: [address] };
  await expect(w.start()).rejects.toThrow(UNSAFE);
  w.oauth.resource = {};
  w.oauth.redirects = { "/.well-known/oauth-protected-resource/signin/mcp": address };
  await expect(w.start()).rejects.toThrow();
  expect(w.sent.some((s) => s.url.startsWith(address))).toBe(false);
  await noConnection(w);
});

it("refuses a private address of the discovery data in the 401 answer", async () => {
  const w = world();
  const handle = w.fake.handle;
  w.fake.handle = async (request) => {
    const res = await handle(request);
    if (res.status !== 401) return res;
    const challenge = 'Bearer resource_metadata="https://10.0.0.1/meta"';
    return new Response(null, { status: 401, headers: { "www-authenticate": challenge } });
  };
  await expect(w.start()).rejects.toThrow(UNSAFE);
});

it("does not follow a token request to a different origin", async () => {
  const w = world();
  const answer = await w.allow(await w.start());
  w.oauth.redirects = { "/as/token": "https://other.vendor.org/token" };
  expect(await w.finish(answer)).toMatchObject({ status: "failed" });
  expect(w.sent.some((s) => s.url.includes("other.vendor.org"))).toBe(false);
  await noConnection(w);
});

it("does not send the token to a different origin", async () => {
  const w = world();
  const id = await w.connect();
  await w.hub.confirmCustomMcpTools(id, { tools: [{ name: "lookup", actionClass: "read" }] });
  w.oauth.redirects = { "/signin/mcp": "https://other.vendor.org/mcp" };
  await expect(w.hub.callCustomMcpTool(id, "lookup", {}, "c1")).rejects.toThrow("moved to a different address");
  expect(w.sent.some((s) => s.url.includes("other.vendor.org"))).toBe(false);
});

it("keeps each secret value out of the disk, the logs, the tools of the Model, and the messages", async () => {
  const w = world();
  w.oauth.metadata = { token_endpoint_auth_methods_supported: ["client_secret_post"] };
  const signIn = await w.start();
  const answer = await w.allow(signIn);
  const beforeCallback = w.disk();
  await w.finish(answer);
  await w.hub.confirmCustomMcpTools(signIn.id, {
    tools: ["lookup", "delete_record"].map((name) => ({ name, actionClass: "read" })),
  });
  const result = await w.hub.callCustomMcpTool(signIn.id, "lookup", {}, "c1");
  const failed = await w.start();
  const denied = await w.finish({ ...(await w.allow(failed)), code: "sample-wrong-code" });
  expect(denied.problem).toBe("The server did not accept the sign-in. Try again.");

  const body = new URLSearchParams(w.sent.find((s) => s.url.endsWith("/as/token"))!.body);
  const values = [
    "sample-mcp-access-token",
    "sample-mcp-refresh-token",
    "sample-client-secret",
    body.get("code_verifier")!,
    answer.state,
    answer.state.split(".")[2]!,
    answer.code,
    // The text of a server error.
    "private text",
  ];
  const seen = {
    disk: beforeCallback + w.disk(),
    logs: logs.join("\n"),
    model: JSON.stringify([await w.hub.customMcpToolsForTurn(), result]),
    api: JSON.stringify([await w.hub.listCustomMcpServers(), denied]),
  };
  // The values are real: the server got them.
  expect(JSON.stringify(w.sent)).toContain("sample-mcp-access-token");
  for (const [place, text] of Object.entries(seen))
    for (const value of values) expect(text.includes(value), `${value} in ${place}`).toBe(false);
  expect(seen.model).toContain("[secret]");
});

it("`Back` stops the sign-in: a later callback, and one that runs now, save no connection", async () => {
  const w = world();
  const first = await w.start();
  const answer = await w.allow(first);
  await w.hub.cancelMcpSignIn(first.id);
  await expect(w.finish(answer)).rejects.toThrow(refused);
  expect(w.oauth.tokenRequests).toBe(0);

  const second = await w.start();
  const answer2 = await w.allow(second);
  const handle = w.fake.handle;
  w.fake.handle = async (request) => {
    // `Back` comes while the server makes the token.
    if (request.url.endsWith("/as/token")) await w.hub.cancelMcpSignIn(second.id);
    return handle(request);
  };
  expect(await w.finish(answer2)).toMatchObject({ status: "failed" });
  expect(w.oauth.tokenRequests).toBe(1);
  w.fake.handle = handle;
  await noConnection(w);

  // The connection was saved in the same moment, and the User did not review it.
  const id = await w.connect();
  await w.hub.cancelMcpSignIn(id);
  await noConnection(w);
  // A connection with a review stays.
  const kept = await w.connect();
  await w.hub.confirmCustomMcpTools(kept, { tools: [{ name: "lookup", actionClass: "read" }] });
  await w.hub.cancelMcpSignIn(kept);
  expect(await w.hub.listCustomMcpServers()).toHaveLength(1);
});

it("saves nothing when the User denies the sign-in", async () => {
  const w = world();
  const signIn = await w.start();
  const { state, iss } = await w.allow(signIn);
  const problem = "The sign-in was not finished. Try again.";
  expect(await w.finish({ state, iss, error: "access_denied" })).toEqual({ id: signIn.id, status: "failed", problem });
  expect(await w.hub.mcpSignInStatus(signIn.id)).toEqual({ id: signIn.id, status: "failed", problem });
  await noConnection(w);
});

it("shows a connection whose token stopped as `needs-sign-in`, and gives its tools to no Bot", async () => {
  const w = world();
  const id = await w.connect();
  await w.hub.confirmCustomMcpTools(id, { tools: [{ name: "lookup", actionClass: "read" }] });
  const status = async () => (await w.hub.listCustomMcpServers()).map((s: McpServerInfo) => s.status);
  expect(await status()).toEqual(["connected"]);
  // The vendor ended the sign-in before its time.
  w.oauth.tokens.clear();
  await expect(w.hub.callCustomMcpTool(id, "lookup", {}, "c1")).rejects.toThrow("needs sign-in");
  expect(await status()).toEqual(["needs-sign-in"]);
  // Also after a refused token, an expired one is never sent.
  vi.useFakeTimers({ now: Date.now() + 3600_000, toFake: ["Date"] });
  const count = w.sent.length;
  expect((await w.hub.refreshCustomMcpServer(id)).status).toBe("needs-sign-in");
  expect(w.sent).toHaveLength(count);
  vi.useRealTimers();

  const second = world();
  const other = await second.connect();
  await second.hub.confirmCustomMcpTools(other, { tools: [{ name: "lookup", actionClass: "read" }] });
  vi.useFakeTimers({ now: Date.now() + 3600_000, toFake: ["Date"] });
  expect((await second.hub.listCustomMcpServers())[0]!.status).toBe("needs-sign-in");
  expect(await second.hub.customMcpToolsForTurn()).toEqual([]);
  const requests = second.sent.length;
  await expect(second.hub.callCustomMcpTool(other, "lookup", {}, "c2")).rejects.toThrow("needs sign-in");
  await second.hub.refreshCustomMcpServer(other);
  expect(second.sent).toHaveLength(requests);
});
