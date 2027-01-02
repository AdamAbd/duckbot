import { testD1 } from "./test-d1";
import { beforeEach, expect, it, vi } from "vite-plus/test";

const h = vi.hoisted(() => ({
  env: {} as Record<string, unknown>,
  session: { userId: "user_1" } as { userId: string } | null,
  liveToken: vi.fn(),
}));
vi.mock("./env", () => ({ env: h.env, isDevelopment: () => true }));
const { d1, binding } = testD1();
h.env["DB"] = binding;
vi.mock("./auth", () => ({ getSession: () => h.session }));
vi.mock("./bots", () => {
  class NotFoundError extends Error {}
  return {
    NotFoundError,
    botBySlug: async (user: string, slug: string) => {
      if (user !== "user_1" || slug !== "cos") throw new NotFoundError();
      return { stub: { liveToken: h.liveToken } };
    },
  };
});
vi.mock("@duckbot/harness", async () => ({
  ...(await import("../../../../packages/harness/src/hub/errors")),
  ...(await import("../../../../packages/harness/src/observability/log")),
  ModelKeyMissingError: class extends Error {},
  SkillSourceError: class extends Error {},
}));

const { Route } = await import("../routes/api/bots.$bot.live");
type Handler = (ctx: { request: Request; params: { bot: string } }) => Promise<Response>;
const handlers = (Route.options as unknown as { server: { handlers: Record<string, Handler> } }).server.handlers;

const post = (bot = "cos", words?: string) =>
  handlers.POST!({
    request: new Request("https://duckbot.test/api/bots/cos/live", {
      method: "POST",
      ...(words === undefined
        ? {}
        : { body: JSON.stringify({ words }), headers: { "Content-Type": "application/json" } }),
    }),
    params: { bot },
  });
beforeEach(() => {
  d1.exec("DELETE FROM verification");
  h.session = { userId: "user_1" };
  h.liveToken.mockReset().mockResolvedValue({
    token: "ek_fake",
    expiresAt: Date.now() + 300000,
    model: "gpt-realtime",
    extra: "sample-byok",
  });
  for (const level of ["log", "info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {});
});
it("checks the session and the Bot owner before minting", async () => {
  expect((await post("other")).status).toBe(404);
  h.session = { userId: "other" };
  expect((await post()).status).toBe(404);
  h.session = null;
  expect((await post()).status).toBe(401);
  expect(h.liveToken).not.toHaveBeenCalled();
});
it("limits requests per User, omits private fields and keeps tokens out of logs and caches", async () => {
  const res = await post();
  expect(res.headers.get("cache-control")).toContain("no-store");
  expect(await res.json()).toEqual({ token: "ek_fake", expiresAt: expect.any(Number), model: "gpt-realtime" });
  for (let i = 1; i < 6; i++) expect((await post()).status).toBe(200);
  expect((await post()).status).toBe(429);
  expect(h.liveToken).toHaveBeenCalledTimes(6);
  for (const log of [console.log, console.info, console.warn, console.error])
    expect(JSON.stringify(vi.mocked(log).mock.calls)).not.toMatch(/ek_fake|sample-byok/);
});

it("allows a silent reconnect and limits all token requests together", async () => {
  for (let i = 0; i < 6; i++) expect((await post()).status).toBe(200);
  const silent = await post("cos", "");
  expect(silent.status).toBe(200);
  expect(silent.headers.get("cache-control")).toContain("no-store");
  expect(h.liveToken).toHaveBeenLastCalledWith("");
  for (let i = 7; i < 16; i++) expect((await post("cos", "a flower")).status).toBe(200);
  expect((await post("cos", "a flower")).status).toBe(429);
  expect(h.liveToken).toHaveBeenCalledTimes(16);
});
