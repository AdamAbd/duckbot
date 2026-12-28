import { beforeEach, expect, it, vi } from "vite-plus/test";

const h = vi.hoisted(() => ({
  session: { userId: "user_1" } as { userId: string } | null,
  makePictureAgain: vi.fn(),
  closePicture: vi.fn(),
  pictureOptions: vi.fn(),
}));
vi.mock("./auth", () => ({ getSession: () => h.session }));
vi.mock("./bots", () => {
  class NotFoundError extends Error {}
  return {
    NotFoundError,
    botBySlug: async (user: string, slug: string) => {
      if (user !== "user_1" || slug !== "cos") throw new NotFoundError();
      return { stub: { makePictureAgain: h.makePictureAgain, closePicture: h.closePicture } };
    },
    hubStub: async (user: string) => ({ pictureOptions: (ref: unknown) => h.pictureOptions(user, ref) }),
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
const pictures = handlersOf((await import("../routes/api/bots.$bot.pictures.$id")).Route);
const options = handlersOf((await import("../routes/api/settings.picture-options")).Route);
const call = (method: "POST" | "DELETE", bot = "cos", body?: unknown) =>
  pictures[method]!({
    request: new Request("https://duckbot.test/x", {
      method,
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    params: { bot, id: "pic_1" },
  });

const picture = { id: "pic_1", state: "making" };
beforeEach(() => {
  h.session = { userId: "user_1" };
  h.makePictureAgain.mockReset().mockResolvedValue(picture);
  h.closePicture.mockReset().mockResolvedValue(undefined);
  h.pictureOptions.mockReset().mockResolvedValue({ quality: ["low"], shape: [] });
  for (const level of ["log", "info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {});
});

it("starts one picture again with the attempt that the User saw", async () => {
  const res = await call("POST", "cos", { attempt: 1 });
  expect([res.status, await res.json()]).toEqual([200, picture]);
  expect(h.makePictureAgain).toHaveBeenCalledExactlyOnceWith("pic_1", 1);
  for (const body of [{}, { attempt: -1 }, { attempt: "1" }])
    expect((await call("POST", "cos", body)).status).toBe(400);
  expect(h.makePictureAgain).toHaveBeenCalledOnce();
});

it("closes the card or stops the call", async () => {
  expect(await (await call("DELETE")).json()).toEqual({ ok: true });
  expect(h.closePicture).toHaveBeenCalledExactlyOnceWith("pic_1");
});

it("tells why a picture does not start", async () => {
  h.makePictureAgain.mockRejectedValue(new Error("[conflict] Change the description and send it again."));
  const res = await call("POST", "cos", { attempt: 1 });
  expect(res.status).toBe(409);
  expect(JSON.stringify(await res.json())).toContain("Change the description and send it again.");
});

it("refuses a request without a session and the Bot of another User", async () => {
  expect((await call("POST", "other", { attempt: 1 })).status).toBe(404);
  expect((await call("DELETE", "other")).status).toBe(404);
  h.session = null;
  expect((await call("POST", "cos", { attempt: 1 })).status).toBe(401);
  expect((await call("DELETE")).status).toBe(401);
  expect(h.makePictureAgain).not.toHaveBeenCalled();
  expect(h.closePicture).not.toHaveBeenCalled();
});

it("lists the options of one Image Model for the signed-in User", async () => {
  const get = (query: string) => options.GET!({ request: new Request(`https://duckbot.test/x${query}`), params: {} });
  const res = await get("?vendor=openrouter&model=sample/painter");
  expect(await res.json()).toEqual({ quality: ["low"], shape: [] });
  expect(h.pictureOptions).toHaveBeenCalledExactlyOnceWith("user_1", {
    vendor: "openrouter",
    model: "sample/painter",
  });
  expect((await get("?vendor=nobody&model=x")).status).toBe(400);
  h.session = null;
  expect((await get("?vendor=openai&model=gpt-image-2")).status).toBe(401);
});
