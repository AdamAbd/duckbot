import { ACCOUNT_REMOVED_SOON, ACCOUNT_STOPPED, API, CONFIRM_SIGN_IN } from "@duckbot/data";
import type { AnyRoute } from "@tanstack/react-router";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { EmailStore } from "../../../../packages/harness/src/surfaces/email/store";
import { testD1 } from "./test-d1";

/**
 * `Delete account` (#231) on the real statements and the real Better Auth. The harness has the tests of the steps, and
 * `delete-account.e2e.ts` runs the flow in the Worker and a browser.
 */
const h = vi.hoisted(() => ({
  env: {} as Record<string, unknown>,
  /** Each call to a Durable Object: a stopped account must reach none. */
  objects: [] as string[],
  logs: [] as string[],
  /** The final date is not here. */
  inTime: true,
}));
vi.mock("./env", () => ({ env: h.env, isDevelopment: () => h.env["ENVIRONMENT"] === "development" }));
vi.mock("cloudflare:workers", () => ({ env: h.env, DurableObject: class {}, waitUntil: () => {} }));
vi.mock("agents", () => ({ Agent: class {} }));
vi.mock("@duckbot/harness/rpc", () => ({
  agentStub: async (kind: string, name: string) => {
    h.objects.push(`${kind} ${name}`);
    const { accountAccess } = await import("./account-deletion");
    return {
      listSecrets: async () => [{}, {}, {}],
      // The real steps are in the harness. This is the first one.
      startAccountDeletion: async () => {
        await accountAccess.end("user_1", DATES);
        return DATES;
      },
      // The real decision is in the harness.
      keepAccount: async () => h.inTime && accountAccess.open("user_1"),
      fetch: async () => new Response("socket"),
      closeSessions: async () => {},
    };
  },
}));
const { d1, binding } = testD1();
h.env["DB"] = binding;
h.env["ENVIRONMENT"] = "development";

const { accountAccess, finalDateEmail } = await import("./account-deletion");
const { auth, findSession, getSession } = await import("./auth");
const { consentedClient } = await import("./agent-access");
const { sessionAlive } = await import("./session-sockets");
const { issueWsTicket, handleChatSocket } = await import("./ws");
const { handleSurfaceSocket, serveReport } = await import("./surfaces");
const { handleRelaySocket } = await import("./desktops");
const { hashReportToken } = await import("@duckbot/harness");

const HOUR = 3_600_000;
const NOW = Date.now();
const DATES = { startedAt: NOW, deleteAt: NOW + 168 * HOUR };
const FINAL = new Date(DATES.deleteAt).toISOString();
const DESKTOP = `dsk_${"a".repeat(26)}`;
const REPORT = "r".repeat(43);
const HOOK = "f".repeat(64);
const count = (table: string, where = "1") =>
  (d1.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).get() as { n: number }).n;
const insert = (table: string, values: Record<string, unknown>) =>
  d1
    .prepare(
      `INSERT INTO ${table} (${Object.keys(values).join(", ")}) VALUES (${Object.keys(values)
        .map(() => "?")
        .join(", ")})`,
    )
    .run(...(Object.values(values) as string[]));
const session = (user: string, id: string, createdAt = Date.now()) =>
  insert("session", {
    id,
    token: `t_${id}`,
    user_id: user,
    expires_at: Date.now() + 24 * HOUR,
    created_at: createdAt,
    updated_at: Date.now(),
  });
const bearer = (id: string) => new Headers({ authorization: `Bearer t_${id}`, "content-type": "application/json" });
const stop = () => accountAccess.end("user_1", DATES);

beforeEach(async () => {
  for (const table of ["user", "verification", "oauth_client"]) d1.exec(`DELETE FROM ${table}`);
  h.objects = [];
  h.logs = [];
  h.inTime = true;
  for (const level of ["info", "warn", "error"] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => void h.logs.push(line.map(String).join(" ")));
  const kv = new Map<string, string>([[`composio-hook:${HOOK}`, "user_1"]]);
  for (const key of Object.keys(h.env)) if (key !== "DB") delete h.env[key];
  Object.assign(h.env, {
    ENVIRONMENT: "production",
    BETTER_AUTH_SECRET: "test-only-secret-0000000000000000",
    BETTER_AUTH_URL: "https://duckbot.example",
    ACCOUNT_DELETION: "on",
    UserHub: "UserHub",
    BotAgent: "BotAgent",
    GroupDO: "GroupDO",
    ChannelDO: "ChannelDO",
    DesktopRelay: { idFromName: (n: string) => n, get: () => ({ fetch: async () => new Response("relay") }) },
    R2: { get: async () => ({ body: "<p>report</p>" }) },
    KV: {
      get: async (key: string, type?: string) => {
        const value = kv.get(key) ?? null;
        return type === "json" && value ? (JSON.parse(value) as unknown) : value;
      },
      put: async (key: string, value: string) => void kv.set(key, value),
      delete: async (key: string) => void kv.delete(key),
    },
  });
  const { password } = await auth.$context;
  insert("oauth_client", { id: "claude", client_id: "claude", name: "A", redirect_uris: "[]" });
  for (const n of [1, 2]) {
    const user = `user_${n}`;
    insert("user", {
      id: user,
      name: "A",
      email: `u${n}@example.com`,
      email_verified: 1,
      created_at: 1,
      updated_at: 1,
    });
    insert("bots", { id: `bot_${n}`, user_id: user, slug: "chief", name: "C", role: "chief-of-staff", created_at: 1 });
    insert("account", {
      id: `a_${n}`,
      account_id: user,
      provider_id: "credential",
      user_id: user,
      password: await password.hash("old-password"),
      created_at: 1,
      updated_at: 1,
    });
    session(user, `${n}_web`);
    session(user, `${n}_phone`);
    insert("oauth_consent", { id: `c_${n}`, client_id: "claude", user_id: user, scopes: "[]", created_at: 1 });
    insert("oauth_refresh_token", {
      id: `r_${n}`,
      token: `r_${n}`,
      client_id: "claude",
      user_id: user,
      scopes: "[]",
    });
  }
  insert("desktops", { id: DESKTOP, user_id: "user_1", name: "Mac", platform: "macos", public_key_hash: "k" });
  insert("groups", { id: "grp_1", user_id: "user_1", name: "G", lead_bot_id: "bot_1" });
  insert("channels", { id: "chn_1", user_id: "user_1", slug: "news", name: "news" });
  insert("email_settings", { user_id: "user_1", handle: "alex", allowed_senders: "[]" });
  insert("reports", {
    id: "rep_1",
    user_id: "user_1",
    bot_id: "bot_1",
    title: "R",
    r2_key: "reports/1",
    token_hash: await hashReportToken(REPORT),
  });
});

type Handler = (ctx: { request: Request; params: Record<string, string> }) => Promise<Response>;
const handlersOf = (route: unknown) =>
  (route as AnyRoute as { options: { server?: { handlers?: Record<string, Handler> } } }).options.server?.handlers ??
  {};

describe("the first step", () => {
  it("ends each session, agent and Pairing of this User only, and saves the dates", async () => {
    await stop();
    const accessOf = (user: string) =>
      ["session", "oauth_consent", "oauth_refresh_token"].map((table) => count(table, `user_id = '${user}'`));
    expect(accessOf("user_1")).toEqual([0, 0, 0]);
    expect(accessOf("user_2")).toEqual([2, 1, 1]);
    expect(count("desktops", "revoked_at IS NULL")).toBe(0);
    expect(count("user", "deletion_started_at IS NOT NULL")).toBe(1);
    expect(count("user", `id = 'user_1' AND deletion_at = ${DATES.deleteAt}`)).toBe(1);
    // It deletes no data, and a repeated step changes nothing.
    await stop();
    for (const table of ["user", "bots", "account"]) expect(count(table)).toBe(2);
    for (const table of ["desktops", "groups", "channels", "reports", "email_settings"]) expect(count(table)).toBe(1);
  });

  it("changes nothing when one part fails", async () => {
    d1.exec("CREATE TRIGGER fail BEFORE DELETE ON oauth_consent BEGIN SELECT RAISE(ABORT, 'no'); END");
    await expect(stop().finally(() => d1.exec("DROP TRIGGER fail"))).rejects.toThrow();
    expect(count("session", "user_id = 'user_1'")).toBe(2);
    expect(count("user", "deletion_started_at IS NOT NULL")).toBe(0);
  });
});

describe("GET and POST /api/me/deletion", async () => {
  const { Route } = await import("../routes/api/me.deletion");
  const send = (method: "GET" | "POST", body?: unknown, id = "1_web") =>
    handlersOf(Route)[method]!({
      params: {},
      request: new Request("https://duckbot.example/api/me/deletion", {
        method,
        headers: bearer(id),
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    });

  it("counts what goes away", async () => {
    const answer = API.accountDeletion.response.parse(await (await send("GET")).json());
    expect(answer).toMatchObject({ bots: 1, secrets: 3 });
    expect(Math.abs(Date.parse(answer.finalDate) - DATES.deleteAt)).toBeLessThan(60_000);
  });

  it.each(["u2@example.com", "u1@example.co", ""])("refuses the email %j and stops nothing", async (email) => {
    const answer = await send("POST", { email });
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: { message: "This is not the email of your account." } });
    expect(h.objects).toEqual([]);
    expect(count("session")).toBe(4);
  });

  it("takes the email as the sign-in does, and gives the final date", async () => {
    const answer = await send("POST", { email: " U1@Example.com " });
    expect(API.deleteAccount.response.parse(await answer.json())).toEqual({ finalDate: FINAL });
    expect(h.objects).toEqual(["UserHub user_1"]);
    expect((await send("GET")).status).toBe(401);
  });

  it("needs `Confirm it's you` after one day", async () => {
    session("user_1", "old", Date.now() - 25 * HOUR);
    const answer = await send("POST", { email: "u1@example.com" }, "old");
    expect(answer.status).toBe(403);
    expect(await answer.json()).toMatchObject({ error: { reason: CONFIRM_SIGN_IN } });
    expect(h.objects).toEqual([]);
  });

  it.each(["", undefined, "off"])("does not exist while the switch is %j", async (value) => {
    h.env["ACCOUNT_DELETION"] = value;
    expect((await send("GET")).status).toBe(404);
    expect((await send("POST", { email: "u1@example.com" })).status).toBe(404);
    expect(h.objects).toEqual([]);
  });
});

describe("the email", () => {
  it("has the date in the time zone of the User", () => {
    const deleteAt = Date.parse("2026-12-31T20:00:00Z");
    expect(finalDateEmail({ deleteAt }, "UTC").subject).toBe("Your Duck Bot account will be deleted on 31 December");
    const mail = finalDateEmail({ deleteAt }, "Asia/Jakarta");
    expect(mail.subject).toContain("1 January");
    expect(mail.text).toContain("On 1 January 2027,");
    expect(mail.text).toContain("https://duckbot.example/sign-in");
  });

  it("goes to the User, and a server without a sender does nothing", async () => {
    const sent = vi.fn(async (_mail: unknown) => ({ messageId: "m" }));
    await accountAccess.sendDate("user_1", DATES);
    Object.assign(h.env, { ACCOUNT_EMAIL_FROM: "no-reply@mail.example", ACCOUNT_EMAIL: { send: sent } });
    await accountAccess.sendDate("user_1", DATES);
    expect(sent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ to: "u1@example.com" }));
    sent.mockRejectedValueOnce(new Error("no"));
    await expect(accountAccess.sendDate("user_1", DATES)).rejects.toThrow();
  });
});

/** The User signed in again during the 7 days. */
describe("in a stopped account", () => {
  const signIn = () =>
    auth.handler(
      new Request("https://duckbot.example/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "192.0.2.1" },
        body: JSON.stringify({ email: "u1@example.com", password: "old-password" }),
      }),
    );
  beforeEach(async () => {
    await stop();
    session("user_1", "new");
  });

  it("the User can sign in and log out, and `getSession` gives the date only", async () => {
    expect((await signIn()).status).toBe(200);
    await expect(getSession(bearer("new"))).rejects.toMatchObject({ finalDate: new Date(DATES.deleteAt) });
    expect(await findSession(bearer("new"))).toMatchObject({ session: { userId: "user_1" } });
    expect(await getSession(bearer("2_web"))).toMatchObject({ userId: "user_2" });
    const out = new Request("https://duckbot.example/api/auth/sign-out", {
      method: "POST",
      headers: new Headers([...bearer("new"), ["origin", "https://duckbot.example"]]),
      body: "{}",
    });
    expect((await auth.handler(out)).status).toBe(200);
    expect(count("session", "id = 'new'")).toBe(0);
  });

  it.each([
    ["GET", "list-accounts"],
    ["GET", "account-info?accountId=a_1"],
    ["POST", "update-user"],
    ["POST", "link-social"],
    ["POST", "unlink-account"],
    ["GET", "token"],
    ["GET", "oauth2/authorize?client_id=claude&response_type=code"],
  ])("Better Auth refuses %s /%s", async (method, path) => {
    const answer = await auth.handler(
      new Request(`https://duckbot.example/api/auth/${path}`, {
        method,
        headers: new Headers([...bearer("new"), ["origin", "https://duckbot.example"]]),
        ...(method === "POST" ? { body: JSON.stringify({ name: "B", provider: "github", accountId: "a_1" }) } : {}),
      }),
    );
    expect(answer.status).toBe(403);
    expect(await answer.json()).toMatchObject({ code: "ACCOUNT_STOPPED" });
  });

  it("no agent gets access, also with a consent from this moment", async () => {
    insert("oauth_consent", { id: "late", client_id: "claude", user_id: "user_1", scopes: "[]", created_at: 1 });
    expect(await consentedClient("user_1", "claude", NOW)).toBeNull();
    expect(await consentedClient("user_2", "claude", NOW)).not.toBeNull();
  });

  it("no chat, Group, Channel or Desktop socket opens, with a session or a ticket", async () => {
    const upgrade = (query = "") =>
      new Request(`https://duckbot.example/ws${query}`, {
        headers: new Headers([...bearer("new"), ["upgrade", "websocket"]]),
      });
    expect(await sessionAlive("user_1", "new")).toBe(false);
    expect((await handleChatSocket(upgrade(), "chief")).status).toBe(401);
    const { ticket } = await issueWsTicket({ userId: "user_1", sessionId: "new" }, "bot_1");
    expect((await handleChatSocket(upgrade(`?ticket=${ticket}`), "chief")).status).toBe(401);
    expect((await handleSurfaceSocket(upgrade(), "group", "grp_1")).status).toBe(401);
    expect((await handleSurfaceSocket(upgrade(), "channel", "news")).status).toBe(401);
    // Also a Pairing that came during the stop.
    d1.exec("UPDATE desktops SET revoked_at = NULL");
    expect((await handleRelaySocket(upgrade(), DESKTOP)).status).toBe(403);
    expect(h.objects).toEqual([]);
  });

  it("no email comes in, no report link opens, and Composio events are lost", async () => {
    expect(await new EmailStore(binding as never).owner("alex")).toBeNull();
    expect((await serveReport(REPORT)).status).toBe(404);
    const { Route } = await import("../routes/api/webhooks.composio.$hookId");
    const answer = await handlersOf(Route)["POST"]!({
      request: new Request("https://duckbot.example/hook", { method: "POST", body: "{}" }),
      params: { hookId: HOOK },
    });
    expect(answer.status).toBe(200);
    const token = crypto.randomUUID();
    d1.prepare("UPDATE email_settings SET resend_hook=? WHERE handle='alex'").run(token);
    const resend = await import("../routes/api/webhooks.resend.$hookId");
    const refused = await handlersOf(resend.Route)["POST"]!({
      request: new Request("https://duckbot.example/hook", { method: "POST", body: "{}" }),
      params: { hookId: token },
    });
    expect(refused.status).toBe(404);
    const tgToken = crypto.randomUUID();
    d1.prepare(
      "INSERT INTO telegram_connections (user_id, hook_id, telegram_bot_id, created_at) VALUES ('user_1', ?, '123456', 1)",
    ).run(tgToken);
    const telegram = await import("../routes/api/webhooks.telegram.$hookId");
    const tgRefused = await handlersOf(telegram.Route)["POST"]!({
      request: new Request("https://duckbot.example/hook", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "valid-secret-token" },
        body: "{}",
      }),
      params: { hookId: tgToken },
    });
    expect(tgRefused.status).toBe(404);
    expect(h.objects).toEqual([]);
    d1.exec("UPDATE user SET deletion_started_at = NULL");
    expect(await new EmailStore(binding as never).owner("alex")).not.toBeNull();
    expect((await serveReport(REPORT)).status).toBe(200);
  });

  /**
   * Routes that answer without a session, so the test below cannot see their check. Add a route here only with the
   * reason why it is safe in a stopped account.
   */
  const WITHOUT_SESSION: Record<string, string> = {
    "auth/$.ts": "Better Auth: the hook in `auth.ts` refuses all paths but the sign-in (test above)",
    "me.deletion.keep.ts": "`Keep account`, the one action of a stopped account (tests below)",
    "auth/desktop.start.ts": "sign-in of an app",
    "auth/desktop.finish.ts": "sign-in of an app",
    "auth/desktop.exchange.ts": "sign-in of an app",
    "auth/desktop.providers.ts": "names of the sign-in providers",
    "password-reset.ts": "the User needs the password to keep the account",
    "password-reset.check.ts": "the User needs the password to keep the account",
    "desktops.pairing.ts": "a code without a User. Only a session can confirm it",
    "desktops.pairing.$pairingId.ts": "a Desktop reads the state of its own code",
    "r.$token.ts": "`serveReport` (test above)",
    "webhooks.resend.$hookId.ts": "D1 excludes stopped accounts before UserHub (test above)",
    "webhooks.telegram.$hookId.ts": "D1 excludes stopped accounts before UserHub (test above)",
    "webhooks.composio.$hookId.ts": "drops the event (test above)",
    "mcp.callback.ts": "shows only the page `Sign-in failed`",
    "mcp.client-metadata.ts": "public document of this server",
    "health.ts": "no User",
  };
  const routes = import.meta.glob<{ Route: unknown }>("../routes/api/**/*.ts");
  const names = Object.keys(routes).map((path) => path.replace("../routes/api/", ""));

  it("has the full list of routes", () => {
    expect(names.length).toBeGreaterThan(130);
    expect(Object.keys(WITHOUT_SESSION).filter((name) => !names.includes(name))).toEqual([]);
  });

  it.each(names.filter((name) => !(name in WITHOUT_SESSION)))("%s refuses each method", async (name) => {
    const handlers = handlersOf((await routes[`../routes/api/${name}`]!()).Route);
    const methods = Object.keys(handlers).filter((method) => method !== "OPTIONS");
    expect(methods).not.toEqual([]);
    for (const method of methods) {
      const answer = await handlers[method]!({
        request: new Request("https://duckbot.example/api/x?id=x", {
          method,
          headers: new Headers([...bearer("new"), ["origin", "https://duckbot.example"]]),
          ...(method === "GET" ? {} : { body: "{}" }),
        }),
        params: new Proxy({}, { get: () => "x" }),
      });
      expect([method, answer.status, await answer.json()]).toEqual([
        method,
        403,
        { error: expect.objectContaining({ reason: ACCOUNT_STOPPED, finalDate: FINAL }) as unknown },
      ]);
    }
    expect(h.objects).toEqual([]);
  });

  it("`mcp.callback.ts` finishes no sign-in", async () => {
    const { Route } = await import("../routes/api/mcp.callback");
    await handlersOf(Route)["GET"]!({
      request: new Request("https://duckbot.example/api/mcp/callback?state=x&code=y", { headers: bearer("new") }),
      params: {},
    });
    expect(h.objects).toEqual([]);
  });
});

describe("POST /api/me/deletion/keep", async () => {
  const { Route } = await import("../routes/api/me.deletion.keep");
  const keep = (id = "new") =>
    handlersOf(Route)["POST"]!({
      params: {},
      request: new Request("https://duckbot.example/api/me/deletion/keep", { method: "POST", headers: bearer(id) }),
    });
  beforeEach(async () => {
    await stop();
    session("user_1", "new");
  });

  it.each(["on", ""])("opens the account, and the switch %j does not matter", async (value) => {
    h.env["ACCOUNT_DELETION"] = value;
    const answer = await keep();
    expect(answer.status).toBe(200);
    expect(API.keepAccount.response.parse(await answer.json())).toEqual({ ok: true });
    expect(h.objects).toEqual(["UserHub user_1"]);
    expect(await getSession(bearer("new"))).toMatchObject({ userId: "user_1" });
    expect(await sessionAlive("user_1", "new")).toBe(true);
    // Each Desktop must pair again, each agent must connect again, and no old session comes back.
    expect(count("desktops", "revoked_at IS NULL")).toBe(0);
    expect(await consentedClient("user_1", "claude", NOW)).toBeNull();
    expect(await getSession(bearer("1_web"))).toBeNull();
    // A sign-in that is more than one day old can keep the account too.
    await stop();
    session("user_1", "old", Date.now() - 25 * HOUR);
    expect((await keep("old")).status).toBe(200);
  });

  it("is refused at the final date, and changes nothing", async () => {
    h.inTime = false;
    const answer = await keep();
    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ error: { reason: ACCOUNT_REMOVED_SOON } });
    expect(count("user", `deletion_at = ${DATES.deleteAt}`)).toBe(1);
  });

  it("needs a session", async () => {
    expect((await keep("nobody")).status).toBe(401);
    expect(h.objects).toEqual([]);
  });

  it("without a state in the `UserHub`, opens only an account whose date did not come", async () => {
    expect(await accountAccess.open("user_1", DATES.deleteAt)).toBe(false);
    expect(await accountAccess.open("user_1", DATES.deleteAt - 1)).toBe(true);
    // An account that is open stays open.
    expect(await accountAccess.open("user_1", DATES.deleteAt)).toBe(true);
    expect(await accountAccess.open("user_2")).toBe(true);
  });

  it("`Log out` keeps the dates", async () => {
    await auth.handler(
      new Request("https://duckbot.example/api/auth/sign-out", {
        method: "POST",
        headers: new Headers([...bearer("new"), ["origin", "https://duckbot.example"]]),
        body: "{}",
      }),
    );
    expect(count("user", `deletion_started_at = ${NOW} AND deletion_at = ${DATES.deleteAt}`)).toBe(1);
  });
});

it("logs no email address", async () => {
  await stop();
  expect(h.logs.join("\n")).not.toContain("example.com");
});
