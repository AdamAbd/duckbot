import { afterEach, expect, it, vi } from "vite-plus/test";

const stub = {
  listLongTerm: vi.fn(async () => []),
  activityLog: vi.fn(async () => ({ day: "2026-12-11", entries: [], days: [] })),
};
vi.mock("./auth", () => ({ getSession: () => ({ userId: "user_1" }) }));
vi.mock("./bots", () => ({ botBySlug: async () => ({ stub }) }));
vi.mock("@duckbot/harness", async () => import("../../../../packages/harness/src/observability/log"));

type Handler = (ctx: { request: Request; params: { bot: string } }) => Promise<Response>;
const handlers = (route: { options: unknown }) =>
  (route.options as { server: { handlers: Record<string, Handler> } }).server.handlers;
const search = handlers((await import("../routes/api/bots.$bot.memory.search")).Route);
const legacy = handlers((await import("../routes/api/bots.$bot.memory.long-term")).Route);
const activity = handlers((await import("../routes/api/bots.$bot.memory.activity")).Route);

afterEach(() => vi.restoreAllMocks());

it("filters Memory for current and earlier apps without recording the search in request logs", async () => {
  const info = vi.spyOn(console, "info").mockImplementation(() => {});
  const q = "privateMemoryProbe";
  const root = "https://duckbot.test/api/bots/cos/memory/";
  const params = { bot: "cos" };
  const post = { method: "POST", body: JSON.stringify({ q }) };
  for (const [handler, request] of [
    [search.POST!, new Request(root + "search", post)],
    [activity.POST!, new Request(root + "activity", post)],
    [legacy.GET!, new Request(root + "long-term?q=" + q)],
    [activity.GET!, new Request(root + "activity?q=" + q)],
  ] as const) {
    expect((await handler({ request, params })).status).toBe(200);
  }
  expect(stub.listLongTerm.mock.calls).toEqual([[q], [q]]);
  expect(stub.activityLog.mock.calls).toEqual([[{ q }], [{ q }]]);
  expect(info).toHaveBeenCalledTimes(4);
  expect(JSON.stringify(info.mock.calls)).not.toContain(q);
});
