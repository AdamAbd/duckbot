import { KNOWS_CUSTOM_PROVIDERS, KNOWS_VENDORS } from "@duckbot/domain";
import { beforeEach, expect, it, vi } from "vite-plus/test";

const h = vi.hoisted(() => ({
  session: { userId: "user_1" } as { userId: string } | null,
  readMessage: vi.fn(),
  readReply: vi.fn(),
  savedReply: vi.fn(),
  vendors: vi.fn(),
}));
vi.mock("./auth", () => ({ getSession: () => h.session }));
vi.mock("./bots", () => {
  class NotFoundError extends Error {}
  return {
    NotFoundError,
    botBySlug: async (user: string, slug: string) => {
      if (user !== "user_1" || slug !== "cos") throw new NotFoundError();
      return { stub: { readMessage: h.readMessage } };
    },
    listBots: async () => [{ id: "bot_1" }],
    botStub: async (user: string, bot: string) => ({ readReply: (text: string) => h.readReply(user, bot, text) }),
    hubStub: async () => ({ listVendors: h.vendors }),
  };
});
vi.mock("./surfaces", async () => {
  const { NotFoundError } = await import("./bots");
  const find = async (user: string, id: string) => {
    if (user !== "user_1" || id !== "g1") throw new NotFoundError();
    return { id };
  };
  return {
    findGroup: find,
    findChannel: find,
    groupStub: async () => ({ savedReply: h.savedReply }),
    channelStub: async () => ({ savedReply: h.savedReply }),
  };
});
vi.mock("@duckbot/harness", async () => ({
  ...(await import("../../../../packages/harness/src/hub/errors")),
  ...(await import("../../../../packages/harness/src/observability/log")),
  ModelKeyMissingError: class extends Error {},
  SkillSourceError: class extends Error {},
}));

type Handler = (ctx: { request: Request; params: Record<string, string> }) => Promise<Response>;
const handlersOf = (route: { options: unknown }) =>
  (route.options as { server: { handlers: Record<string, Handler> } }).server.handlers;
const bots = handlersOf((await import("../routes/api/bots.$bot.messages.$id.speech")).Route);
const groups = handlersOf((await import("../routes/api/groups.$group.messages.$id.speech")).Route);
const channels = handlersOf((await import("../routes/api/channels.$channel.messages.$id.speech")).Route);
const vendors = handlersOf((await import("../routes/api/settings.vendors")).Route);
const post = (handlers: Record<string, Handler>, params: Record<string, string>) =>
  handlers.POST!({ request: new Request("https://duckbot.test/x", { method: "POST" }), params });

const audio = new TextEncoder().encode("mp3").buffer;
beforeEach(() => {
  h.session = { userId: "user_1" };
  h.readMessage.mockReset().mockResolvedValue({ audio, cut: false });
  h.readReply.mockReset().mockResolvedValue({ audio, cut: true });
  h.savedReply.mockReset().mockResolvedValue({ botId: "bot_1", text: "A private answer" });
  for (const level of ["log", "info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {});
});

it("answers with audio that no cache keeps", async () => {
  const res = await post(bots, { bot: "cos", id: "m1" });
  expect([res.status, res.headers.get("content-type"), res.headers.get("cache-control")]).toEqual([
    200,
    "audio/mpeg",
    "no-store",
  ]);
  expect(await res.text()).toBe("mp3");
  expect(h.readMessage).toHaveBeenCalledWith("m1");
  expect(res.headers.has("x-duckbot-speech-cut")).toBe(false);
});

it.each([
  ["a Group", groups, { group: "g1", id: "m1" }],
  ["a Channel", channels, { channel: "g1", id: "m1" }],
])("the author of a reply in %s reads it, and a Desktop can see that it is cut", async (_name, route, params) => {
  const res = await post(route, params);
  expect(h.readReply).toHaveBeenCalledWith("user_1", "bot_1", "A private answer");
  expect(res.headers.get("x-duckbot-speech-cut")).toBe("1");
  expect(res.headers.get("access-control-expose-headers")).toContain("x-duckbot-speech-cut");
  expect(JSON.stringify(vi.mocked(console.info).mock.calls)).not.toContain("private");
});

it("tells why a stopped Model does not read, with a code that an earlier app knows", async () => {
  h.readMessage.mockRejectedValue(new Error("[model_stopped] The Model stopped."));
  const res = await post(bots, { bot: "cos", id: "m1" });
  expect(res.status).toBe(409);
  expect(await res.json()).toEqual({
    error: { code: "conflict", message: "The Model stopped.", reason: "model_stopped" },
  });
});

it("refuses a request without a session, a conversation of another User, and a deleted Bot", async () => {
  expect((await post(bots, { bot: "other", id: "m1" })).status).toBe(404);
  expect((await post(groups, { group: "other", id: "m1" })).status).toBe(404);
  h.savedReply.mockResolvedValue({ botId: "bot_gone", text: "Old" });
  expect((await post(groups, { group: "g1", id: "m1" })).status).toBe(404);
  h.session = null;
  for (const route of [bots, groups, channels]) expect((await post(route, {})).status).toBe(401);
  expect(h.readReply).not.toHaveBeenCalled();
  expect(h.readMessage).not.toHaveBeenCalled();
});

it("shows ElevenLabs only to an app that knows it: an earlier app refuses the full list", async () => {
  h.vendors.mockResolvedValue([{ vendor: "openai" }, { vendor: "elevenlabs" }]);
  const list = async (query: string) =>
    (await vendors.GET!({ request: new Request(`https://duckbot.test/x${query}`), params: {} })).json();
  expect(await list("")).toEqual([{ vendor: "openai" }]);
  expect(await list(`?${KNOWS_VENDORS.name}=${KNOWS_VENDORS.value}`)).toHaveLength(2);
});

it("shows a custom provider only to an app that knows it: an earlier app reads it as the old provider", async () => {
  const old = { vendor: "openai-compatible" };
  const custom = { vendor: "openai-compatible", provider: "custom_aaaaaaaaaaaaaaaa" };
  h.vendors.mockResolvedValue([old, custom]);
  const list = async (query: string) =>
    (await vendors.GET!({ request: new Request(`https://duckbot.test/x${query}`), params: {} })).json();
  expect(await list(`?${KNOWS_VENDORS.name}=${KNOWS_VENDORS.value}`)).toEqual([old]);
  expect(await list(`?${KNOWS_CUSTOM_PROVIDERS.name}=${KNOWS_CUSTOM_PROVIDERS.value}`)).toEqual([old, custom]);
});
