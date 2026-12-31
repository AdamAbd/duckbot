import { API } from "@duckbot/data";
import type { LoggedInDevice } from "@duckbot/domain";
import type { AnyRoute } from "@tanstack/react-router";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { testD1 } from "./test-d1";

/** The real statements, routes and Better Auth on `node:sqlite`. `devices.e2e.ts` uses the real sockets. */
const h = vi.hoisted(() => ({
  env: {} as Record<string, unknown>,
  /** Per Durable Object: the open sockets, as the ID of their session. */
  sockets: {} as Record<string, string[]>,
  fail: 0,
  saved: [] as unknown[],
}));
vi.mock("./env", () => ({ env: h.env, isDevelopment: () => true }));
vi.mock("./bots", () => {
  const stub = (kind: string) => async (userId: string, id: string) => {
    const name = `${kind}:${userId}:${id}`;
    return {
      fetch: async (request: Request) => {
        (h.sockets[name] ??= []).push(request.headers.get("x-duckbot-session")!);
        return new Response("open");
      },
      closeSessions: async (ids: string[]) => {
        if (h.fail-- > 0) throw new Error("the object is not available");
        h.sockets[name] = (h.sockets[name] ?? []).filter((s) => !ids.includes(s));
      },
    };
  };
  return {
    NotFoundError: class extends Error {},
    findBot: async () => ({ id: "bot_1" }),
    listBots: async () => [],
    hubStub: async () => ({
      notificationDevices: async () => h.saved,
      onboardingState: async () => ({ hasModelKey: false }),
    }),
    botStub: stub("bot"),
    groupStub: stub("group"),
    channelStub: stub("channel"),
  };
});
// The index of the harness needs the Workers runtime.
vi.mock("@duckbot/harness", async () => ({
  ...(await import("../../../../packages/harness/src/observability/log")),
  SESSION_HEADER: "x-duckbot-session",
  RPC_ERROR: /^never$/,
  ModelKeyMissingError: class extends Error {},
  SkillSourceError: class extends Error {},
}));

const { d1, binding } = testD1();
h.env["DB"] = binding;

const { auth } = await import("./auth");
const { changePassword, checkPassword } = await import("./password");
const { desktopExchange } = await import("./desktop-auth");
const { handleChatSocket } = await import("./ws");
const { handleSurfaceSocket } = await import("./surfaces");
const [all, one, current, me] = (
  await Promise.all([
    import("../routes/api/devices"),
    import("../routes/api/devices.$id"),
    import("../routes/api/devices.current"),
    import("../routes/api/me"),
  ])
).map((m) => m.Route as unknown as AnyRoute) as [AnyRoute, AnyRoute, AnyRoute, AnyRoute];

const DAY = 86_400_000;
const CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
type Handler = (ctx: { request: Request; params: { id: string } }) => Promise<Response>;

function send(
  route: AnyRoute,
  method: string,
  sessionId: string,
  { id = "", body }: { id?: string; body?: unknown } = {},
) {
  const request = new Request("http://localhost:3000/api/devices", {
    method,
    headers: { authorization: `Bearer token-${sessionId}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const { handlers } = (route.options as unknown as { server: { handlers: Record<string, Handler> } }).server;
  return handlers[method]!({ request, params: { id } });
}
const list = async (sessionId: string) => (await (await send(all, "GET", sessionId)).json()) as LoggedInDevice[];
const openSocket = (sessionId: string, kind: "bot" | "group" | "channel" = "bot") => {
  const request = new Request("http://localhost:3000/ws", {
    headers: { upgrade: "websocket", authorization: `Bearer token-${sessionId}` },
  });
  return kind === "bot" ? handleChatSocket(request, "chief") : handleSurfaceSocket(request, kind, `${kind}-1`);
};
const sessions = () => (d1.prepare("SELECT id FROM session ORDER BY id").all() as { id: string }[]).map((s) => s.id);
const row = (id: string) => d1.prepare("SELECT * FROM session WHERE id = ?").get(id) as Record<string, unknown>;
function session(id: string, user: string, values: Record<string, string | number | null> = {}) {
  const now = Date.now();
  const all = {
    id,
    token: `token-${id}`,
    user_id: user,
    expires_at: now + 7 * DAY,
    created_at: now,
    updated_at: now,
    app: "web",
    user_agent: CHROME,
    ...values,
  };
  const keys = Object.keys(all);
  d1.prepare(`INSERT INTO session (${keys.join()}) VALUES (${keys.map(() => "?").join()})`).run(...Object.values(all));
}

beforeEach(async () => {
  for (const table of ["user", "verification"]) d1.exec(`DELETE FROM ${table}`);
  h.sockets = {};
  h.fail = 0;
  for (const level of ["info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {});
  const { password } = await auth.$context;
  for (const n of [1, 2]) {
    d1.exec(`
      INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
        VALUES ('user_${n}', 'A', 'u${n}@example.com', 1, 1, 1);
      INSERT INTO bots (id, user_id, slug, name, role, created_at) VALUES ('bot_${n}', 'user_${n}', 'chief', 'Chief', 'chief-of-staff', 1);
      INSERT INTO groups (id, user_id, name, lead_bot_id, responder_mode, round_limit, created_at)
        VALUES ('group-${n}', 'user_${n}', 'G', 'bot_${n}', 'lead', 6, 1);
      INSERT INTO channels (id, user_id, slug, name, created_at) VALUES ('chn_${n}', 'user_${n}', 'channel-${n}', 'c', 1);`);
    d1.prepare(
      "INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at) VALUES (?, ?, 'credential', ?, ?, 1, 1)",
    ).run(`p_${n}`, `user_${n}`, `user_${n}`, await password.hash("old-password"));
  }
  session("s_mine", "user_1");
  session("s_phone", "user_1", { app: "android", device_name: "Pixel 9", updated_at: Date.now() - 300_000 });
  session("s_theirs", "user_2");
});

describe("the list", () => {
  it("has the devices of this User, this one first, and no token", async () => {
    session("s_old", "user_1", { app: null, user_agent: "okhttp/4.12.0", updated_at: Date.now() - DAY });
    session("s_expired", "user_1", { expires_at: Date.now() - 1 });
    d1.exec(`UPDATE session SET updated_at = ${Date.now() - 2 * DAY} WHERE id = 's_mine'`);
    const answer = await send(all, "GET", "s_mine");
    const text = await answer.text();
    expect(text).not.toContain("token");
    const devices = API.listDevices.response.parse(JSON.parse(text));
    expect(devices).toMatchObject([
      { id: "s_mine", name: "Chrome on Windows", app: "web", current: true },
      { id: "s_phone", name: "Pixel 9", app: "android", current: false },
      { id: "s_old", name: "Android phone", app: "android", current: false },
    ]);
    // The request itself is a use.
    expect(Date.now() - Date.parse(devices[0]!.lastUsedAt)).toBeLessThan(60_000);
  });

  it("opens without a new sign-in, but a log out needs one", async () => {
    d1.exec(`UPDATE session SET created_at = ${Date.now() - 2 * DAY}`);
    expect(await list("s_mine")).toHaveLength(2);
    for (const answer of [await send(one, "DELETE", "s_mine", { id: "s_phone" }), await send(all, "DELETE", "s_mine")])
      expect([answer.status, ((await answer.json()) as { error: { reason: string } }).error.reason]).toEqual([
        403,
        "confirm_sign_in",
      ]);
    expect(sessions()).toHaveLength(3);
  });

  it("saves the name of an app without control characters, and only for this session", async () => {
    const body = { app: "desktop", name: `  Work\u0000\nMac\u202e ${"x".repeat(200)}` };
    expect((await send(current, "PUT", "s_mine", { body })).status).toBe(200);
    const [mine, phone] = await list("s_mine");
    expect(mine!.name).toMatch(/^Work Mac x+$/);
    expect(mine!.name).toHaveLength(60);
    expect(phone!.name).toBe("Pixel 9");
    expect((await send(current, "PUT", "s_mine", { body: { app: "web", name: "x" } })).status).toBe(400);
    // Without a name, the server chooses one.
    await send(current, "PUT", "s_mine", { body: { app: "desktop", name: "\u0007" } });
    expect((await list("s_mine"))[0]!.name).toBe("Windows PC");
  });
});

describe("log out", () => {
  const openAll = async () => {
    for (const id of ["s_mine", "s_phone"])
      for (const kind of ["bot", "group", "channel"] as const) await openSocket(id, kind);
    await openSocket("s_theirs");
    expect(Object.values(h.sockets).flat()).toHaveLength(7);
  };
  /** The sockets of the phone closed, all others are open, and the phone cannot connect again. */
  const phoneIsOut = async (mine = ["s_mine", "s_mine", "s_mine"]) => {
    expect(Object.values(h.sockets).flat().sort()).toEqual([...mine, "s_theirs"].sort());
    for (const kind of ["bot", "group", "channel"] as const)
      expect((await openSocket("s_phone", kind)).status).toBe(401);
    expect((await send(all, "GET", "s_phone")).status).toBe(401);
  };

  it("of one device", async () => {
    await openAll();
    session("s_tablet", "user_1");
    expect((await send(one, "DELETE", "s_mine", { id: "s_phone" })).status).toBe(200);
    expect(sessions()).toEqual(["s_mine", "s_tablet", "s_theirs"]);
    await phoneIsOut();
    // A second click on another device is not an error.
    expect((await send(one, "DELETE", "s_mine", { id: "s_phone" })).status).toBe(200);
  });

  it("of all other devices", async () => {
    await openAll();
    expect((await send(all, "DELETE", "s_mine")).status).toBe(200);
    expect(sessions()).toEqual(["s_mine", "s_theirs"]);
    await phoneIsOut();
  });

  it("with a password change", async () => {
    await openAll();
    const me = { userId: "user_1", sessionId: "s_mine" };
    const account = await checkPassword(me, "old-password");
    if (account instanceof Response) throw new Error("refused");
    await changePassword(me, account, "new-password", true);
    await phoneIsOut();
  });

  it("of this device in the app itself", async () => {
    await openAll();
    const request = new Request("http://localhost:3000/api/auth/sign-out", {
      method: "POST",
      headers: { authorization: "Bearer token-s_phone", "content-type": "application/json" },
      body: "{}",
    });
    expect((await auth.handler(request)).status).toBe(200);
    expect(sessions()).toEqual(["s_mine", "s_theirs"]);
    await phoneIsOut();
  });

  it("tries again when a Bot does not answer, and does not fail for the User", async () => {
    await openAll();
    h.fail = 1;
    expect((await send(all, "DELETE", "s_mine")).status).toBe(200);
    await phoneIsOut();
  });

  it("closes a socket that opened at the same time", async () => {
    // The log out comes after the check of the session.
    const prepare = binding.prepare;
    let reads = 0;
    vi.spyOn(binding, "prepare").mockImplementation((query) => {
      if (query.startsWith("select") && query.includes('from "session"') && ++reads === 2)
        d1.exec("DELETE FROM session WHERE id = 's_phone'");
      return prepare(query);
    });
    await openSocket("s_phone");
    vi.mocked(binding.prepare).mockRestore();
    expect(sessions()).not.toContain("s_phone");
    expect(Object.values(h.sockets).flat()).not.toContain("s_phone");
  });

  it("keeps the Pairing of a Desktop", async () => {
    const pairing = () => d1.prepare("SELECT * FROM desktops").all();
    d1.exec(
      "INSERT INTO desktops (id, user_id, name, platform, public_key_hash) VALUES ('d_1', 'user_1', 'Mac', 'macos', 'h')",
    );
    const before = pairing();
    session("s_desktop", "user_1", { app: "desktop" });
    await send(one, "DELETE", "s_mine", { id: "s_desktop" });
    await send(all, "DELETE", "s_mine");
    expect(sessions()).toEqual(["s_mine", "s_theirs"]);
    expect(pairing()).toEqual(before);
  });

  it("does not touch this session or a session of another User", async () => {
    expect((await send(one, "DELETE", "s_mine", { id: "s_mine" })).status).toBe(400);
    await send(one, "DELETE", "s_mine", { id: "s_theirs" });
    expect(sessions()).toEqual(["s_mine", "s_phone", "s_theirs"]);
  });
});

describe("the browser that signs in an app", () => {
  const exchange = async () => {
    h.env["KV"] = { get: async () => ({ token: "token-s_browser" }), delete: async () => {} };
    const headers = new Headers({ origin: "tauri://localhost", "user-agent": "Mozilla/5.0 (Macintosh)" });
    const answer = await desktopExchange("code", headers);
    const token = answer.headers.get("set-auth-token");
    return (d1.prepare("SELECT id FROM session WHERE token = ?").get(token) as { id: string }).id;
  };

  it("is not a second device, and it ends together with the app", async () => {
    session("s_browser", "user_1", { app_session_id: "pending" });
    const app = await exchange();
    const names = async () => (await list("s_mine")).map((d) => d.name).sort();
    expect(await names()).toEqual(["Chrome on Windows", "Mac", "Pixel 9"]);
    expect(row(app)).toMatchObject({ app: "desktop", app_session_id: null });
    // An earlier confirmation page can read `/api/me` without using the web app.
    expect((await send(me, "GET", "s_browser")).status).toBe(200);
    expect(await names()).toHaveLength(3);
    await send(one, "DELETE", "s_mine", { id: app });
    expect(sessions()).not.toContain("s_browser");
  });

  it("is a device when the User also uses Duck Bot there", async () => {
    session("s_browser", "user_1", { app_session_id: "pending" });
    const app = await exchange();
    expect((await list("s_browser"))[0]).toMatchObject({ id: "s_browser", current: true });
    expect(await list("s_mine")).toHaveLength(4);
    await send(one, "DELETE", "s_mine", { id: app });
    expect(sessions()).toContain("s_browser");
  });

  it("stays a device when it was signed in before", async () => {
    session("s_browser", "user_1");
    await exchange();
    expect(await list("s_mine")).toHaveLength(4);
  });
});

it("lists the devices with notifications by name, this one first, without the session of another device (#232)", async () => {
  session("s_expired", "user_1", { expires_at: Date.now() - 1, app: "desktop", device_name: "MacBook Pro" });
  h.saved = [
    { id: "push_old", app: "android", state: "on", sessionId: null },
    { id: "push_1", app: "android", state: "off", sessionId: "s_phone" },
    { id: "push_2", app: "desktop", state: "blocked", sessionId: "s_expired" },
    { id: "push_3", app: "web", state: "on", sessionId: "s_mine" },
  ];
  const { Route } = await import("../routes/api/notifications.devices");
  const text = await (await send(Route as unknown as AnyRoute, "GET", "s_mine")).text();
  expect(text).not.toContain("s_");
  const devices = API.listNotificationDevices.response.parse(JSON.parse(text));
  expect(devices[0]).toEqual({ id: "push_3", name: "Chrome on Windows", app: "web", state: "on", current: true });
  expect(
    devices
      .slice(1)
      .map((d) => [d.name, d.app, d.state, d.current])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  ).toEqual([
    ["Android phone", "android", "on", false],
    ["MacBook Pro", "desktop", "blocked", false],
    ["Pixel 9", "android", "off", false],
  ]);

  session("s_webview", "user_1", { app: null });
  h.saved = [{ id: "push_4", app: "desktop", state: "on", sessionId: "s_webview" }];
  const webview = await send(Route as unknown as AnyRoute, "GET", "s_mine");
  expect(await webview.json()).toMatchObject([{ name: "Windows PC", app: "desktop" }]);
});

describe("a new sign-in", () => {
  const signIn = async (headers: Record<string, string>) => {
    const answer = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify({ email: "u1@example.com", password: "old-password" }),
      }),
    );
    expect(answer.status).toBe(200);
    return d1.prepare("SELECT app, ip_address AS ip FROM session ORDER BY created_at DESC, rowid DESC").get();
  };

  it("saves the app, also of an older app that sends no name", async () => {
    expect(await signIn({ origin: "tauri://localhost" })).toMatchObject({ app: "desktop" });
    expect(await signIn({ "expo-origin": "duckbot://", "user-agent": "okhttp/4.12.0" })).toMatchObject({
      app: "android",
    });
    expect(await signIn({ "user-agent": CHROME })).toMatchObject({ app: "web" });
  });

  it("reads the address only from Cloudflare", async () => {
    const spoofed = { "x-forwarded-for": "203.0.113.7" };
    expect(await signIn({ ...spoofed, "cf-connecting-ip": "192.0.2.1" })).toMatchObject({ ip: "192.0.2.1" });
    expect((await signIn(spoofed))!["ip"]).not.toBe("203.0.113.7");
  });
});
