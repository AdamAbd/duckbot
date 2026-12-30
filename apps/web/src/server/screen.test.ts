import { expect, it, vi } from "vite-plus/test";
import { testD1 } from "./test-d1";

const h = vi.hoisted(() => ({
  env: { DB: null as unknown, SYNTHETIC_SCREEN: "on", INSTABOX_API_URL: "http://localhost:4100" },
  select: vi.fn(),
  log: vi.fn(),
}));
vi.mock("./env", () => ({ env: h.env }));
vi.mock("./auth", () => ({ getSession: () => ({ userId: "one", sessionId: "sign-in", app: "web" }) }));
vi.mock("./bots", () => ({
  findBot: async () => ({ id: "bot" }),
  botStub: async () => ({
    getSettings: async () => ({ execution: "computer", policy: { levels: { read: "allow" } } }),
  }),
  hubStub: h.select,
  NotFoundError: class extends Error {},
}));
vi.mock("@duckbot/harness", () => ({ logEvent: h.log }));
const { d1, binding } = testD1();
h.env.DB = binding;
const { handleScreen } = await import("./screen");
const { withUser } = await import("./http");
const route = "/api/computers";
function call(body: unknown) {
  const request = new Request("http://localhost" + route, { method: "PUT", body: JSON.stringify(body) });
  return withUser(request, route, (s) => handleScreen(request, s));
}
it("selects the relay only after ownership and keeps private data out of request logs", async () => {
  d1.exec(`INSERT INTO user (id,name,email,email_verified,created_at,updated_at) VALUES ('two','B','b@example.com',1,1,1),('one','A','a@example.com',1,1,1);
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
  h.select.mockResolvedValue({ screen: async () => ({ kind: "picture", picture }) });
  const response = await call(request);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual({ kind: "picture", picture });
  expect(h.log).toHaveBeenCalled();
  const logs = JSON.stringify(h.log.mock.calls);
  for (const privateData of [
    "key-press",
    "terminal-bytes",
    "https://synthetic.test",
    "sentinel-secret",
    picture,
    request.key,
  ])
    expect(logs).not.toContain(privateData);
});
