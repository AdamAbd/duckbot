import { API } from "@duckbot/data";
import { beforeEach, expect, it, vi } from "vite-plus/test";
import { testD1 } from "./test-d1";

/** The limit of `Send a test` (#237), with the real statement on `node:sqlite`. */
const h = vi.hoisted(() => ({ env: {} as Record<string, unknown>, user: "user_1", tests: 0, desk: [] as unknown[] }));
vi.mock("./env", () => ({ env: h.env, isDevelopment: () => true }));
vi.mock("./auth", () => ({ getSession: async () => ({ userId: h.user, sessionId: "s_1" }) }));
vi.mock("./bots", () => ({
  NotFoundError: class extends Error {},
  findBot: async () => ({ id: "bot_1" }),
  hubStub: async () => ({
    sendTestNotification: async () => (h.tests++, { sent: 1, closed: 0, failed: 0 }),
    listDesk: async (...input: unknown[]) => (
      h.desk.push(input),
      { needsYou: [], doneWhileAway: [], tests: ["test_1"] }
    ),
  }),
}));
// The index of the harness needs the Workers runtime.
vi.mock("@duckbot/harness", async () => ({
  ...(await import("../../../../packages/harness/src/observability/log")),
  RPC_ERROR: /^never$/,
  ModelKeyMissingError: class extends Error {},
  SkillSourceError: class extends Error {},
}));
const { d1, binding } = testD1();
h.env["DB"] = binding;
const routes = await Promise.all([import("../routes/api/notifications.send-test"), import("../routes/api/desk")]);

type Handler = (ctx: { request: Request }) => Promise<Response>;
const [sendTest, desk] = routes.map(({ Route }) => (method: string, path: string) => {
  const { handlers } = (Route.options as unknown as { server: { handlers: Record<string, Handler> } }).server;
  return handlers[method]!({ request: new Request(`http://localhost:3000${path}`, { method }) });
}) as [(method: string, path: string) => Promise<Response>, (method: string, path: string) => Promise<Response>];
const test = () => sendTest("POST", API.sendTestNotification.path);

beforeEach(() => {
  d1.exec("DELETE FROM verification");
  Object.assign(h, { user: "user_1", tests: 0, desk: [] });
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-29T10:00:00Z") });
  for (const level of ["log", "info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {});
  return () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  };
});

it("permits 5 tests in 10 minutes for one User, also at the same time", async () => {
  const answers = await Promise.all(Array.from({ length: 7 }, test));
  expect(answers.map((a) => a.status).sort()).toEqual([200, 200, 200, 200, 200, 429, 429]);
  expect(h.tests).toBe(5);
  const refused = answers.find((a) => a.status === 429)!;
  expect(await refused.json()).toEqual({
    error: { code: "rate_limited", message: "Too many tries. Wait 10 minutes.", retryAfterSeconds: 600 },
  });
  h.user = "user_2";
  expect((await test()).status).toBe(200);
  h.user = "user_1";
  vi.setSystemTime(new Date("2026-12-29T10:10:00Z"));
  expect(API.sendTestNotification.response.parse(await (await test()).json())).toEqual({
    sent: 1,
    closed: 0,
    failed: 0,
  });
});

it("gives the session to Desk only when a Desktop asks", async () => {
  const answer = await desk("GET", "/api/desk?desktop=1");
  expect(API.listDesk.response.parse(await answer.json()).tests).toEqual(["test_1"]);
  await desk("GET", "/api/desk");
  expect(h.desk.map((input) => (input as unknown[])[1])).toEqual(["s_1", undefined]);
});
