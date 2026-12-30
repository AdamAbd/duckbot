import { expect, it, vi } from "vite-plus/test";
import { adminAnalytics } from "./admin-analytics";
import { testD1 } from "./test-d1";

const h = vi.hoisted(() => ({
  env: { DB: null as unknown, SYNTHETIC_SCREEN: "on", INSTABOX_API_URL: "http://localhost:4100" },
  select: vi.fn(),
  active: vi.fn(),
  account: "PRIMARY",
  log: vi.fn(),
}));
vi.mock("./env", () => ({ env: h.env }));
vi.mock("./auth", () => ({ getSession: () => ({ userId: "one", sessionId: "sign-in", app: "web" }) }));
vi.mock("./bots", () => ({
  findBot: async () => ({ id: "bot" }),
  botStub: async () => ({
    hasActiveComputerRun: h.active,
    getSettings: async () => ({
      execution: "computer",
      sandboxAccount: h.account,
      policy: { levels: { read: "allow", write: "allow" } },
    }),
  }),
  hubStub: h.select,
  NotFoundError: class extends Error {},
}));
vi.mock("@duckbot/harness", () => ({ logEvent: h.log }));
const { d1, binding } = testD1();
h.env.DB = binding;
d1.exec(
  "INSERT INTO user (id,name,email,email_verified,created_at,updated_at) VALUES ('one','A','a@example.com',1,1,1)",
);
const { handleScreen } = await import("./screen");
const { withUser } = await import("./http");
const route = "/api/computers";
function call(body: unknown) {
  const request = new Request("http://localhost" + route, { method: "PUT", body: JSON.stringify(body) });
  return withUser(request, route, (s) => handleScreen(request, s));
}
it("selects the relay only after ownership and keeps private data out of request logs", async () => {
  h.account = "PRIMARY";
  h.select.mockClear();
  d1.exec(`INSERT INTO user (id,name,email,email_verified,created_at,updated_at) VALUES ('two','B','b@example.com',1,1,1);
 INSERT INTO computers (id,user_id,provider,external_id,name,status) VALUES ('target','two','instabox','external','Test','running')`);
  const request = {
    bot: "chief-of-staff",
    targetId: "target",
    surface: "web",
    mode: "view",
    action: "connect",
    key: crypto.randomUUID(),
  };
  expect((await call(request)).status).toBe(403);
  expect(h.select).not.toHaveBeenCalled();
  d1.exec("UPDATE computers SET user_id='one'");
  for (const change of [
    { mode: "control" },
    { input: "key-press" },
    { terminal: "terminal-bytes" },
    { url: "https://synthetic.test" },
    { secret: "sentinel-secret" },
    { surface: "desktop" },
  ]) {
    expect((await call({ ...request, ...change })).ok).toBe(false);
  }
  expect(h.select).not.toHaveBeenCalled();
  const picture = "data:image/svg+xml,synthetic-pixels";
  const listSecrets = vi
    .fn()
    .mockResolvedValue([
      { name: "INSTABOX_API_KEY", kind: "instabox-key", available: true, binding: { host: "localhost:4100" } },
    ]);
  h.select.mockResolvedValue({
    listSecrets,
    screen: async ({ action }: { action: string }) =>
      action === "disconnect" ? { kind: "ended" } : { kind: "picture", picture },
  });
  const response = await call(request);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual({ kind: "picture", picture });
  listSecrets.mockResolvedValue([
    { name: "INSTABOX_API_KEY_OTHER", kind: "instabox-key", available: true, binding: { host: "localhost:4100" } },
  ]);
  expect((await call({ ...request, action: "frame" })).status).toBe(403);
  expect((await call(request)).status).toBe(403);
  expect(await (await call({ ...request, action: "disconnect" })).json()).toEqual({ kind: "ended" });
  expect(h.log).toHaveBeenCalled();
  d1.exec("CREATE TABLE d1_migrations(name TEXT, applied_at TEXT)");
  d1.exec("INSERT INTO d1_migrations VALUES('0021_admin_activity.sql','2026-01-01 00:00:00')");
  const analytics = await adminAnalytics(binding as unknown as D1Database, 7);
  const telemetry = JSON.stringify([h.log.mock.calls, analytics]);
  for (const privateData of [
    "key-press",
    "terminal-bytes",
    "https://synthetic.test",
    "sentinel-secret",
    picture,
    request.key,
  ])
    expect(telemetry).not.toContain(privateData);
});

it("keeps control on the first Surface when a Bot reports a conflicting Run", async () => {
  h.account = "OTHER";
  d1.exec(`INSERT INTO bots (id,user_id,slug,name,role,created_at) VALUES ('bot','one','chief-of-staff','Chief','chief-of-staff',1);
 INSERT INTO computers (id,user_id,account,provider,external_id,name,status) VALUES ('second','one','OTHER','instabox','second','Test','running')`);
  const screen = vi.fn().mockResolvedValue({ kind: "grant", key: crypto.randomUUID() });
  h.select.mockResolvedValue({
    listSecrets: async () => [
      { name: "INSTABOX_API_KEY_OTHER", kind: "instabox-key", available: true, binding: { host: "localhost:4100" } },
    ],
    screen,
    cancelScreenGrant: vi.fn(),
  });
  h.active.mockResolvedValueOnce(true);
  const move = {
    bot: "chief-of-staff",
    targetId: "second",
    surface: "web",
    mode: "control",
    action: "move",
    key: crypto.randomUUID(),
    from: crypto.randomUUID(),
  };
  expect(await (await call(move)).json()).toEqual({ kind: "busy" });
  expect(h.active).toHaveBeenCalledWith("second");
  expect(screen).not.toHaveBeenCalled();
});
