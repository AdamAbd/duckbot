import { API, CONFIRM_SIGN_IN } from "@duckbot/data";
import type { AnyRoute } from "@tanstack/react-router";
import { beforeEach, expect, it, vi } from "vite-plus/test";

/** The real routes. The session, the Durable Objects and R2 are fakes: the harness has the tests of the work. */
const h = vi.hoisted(() => ({
  user: null as { userId: string; signedInAt: Date } | null,
  calls: [] as string[],
  /** Per User: the files that can be downloaded now. */
  files: {} as Record<string, string[]>,
  objects: new Map<string, string>(),
  desk: { needsYou: [], doneWhileAway: [] as Array<{ type: string }> },
}));
vi.mock("./env", () => ({
  env: {
    R2: {
      get: async (key: string) => {
        const text = h.objects.get(key);
        return text === undefined ? null : { body: text, size: text.length };
      },
    },
  },
}));
vi.mock("./auth", () => ({ getSession: async () => h.user }));
vi.mock("./bots", () => ({
  NotFoundError: class extends Error {},
  findBot: async () => ({ id: "bot_1" }),
  hubStub: async (userId: string) => ({
    getDataDownload: async () => ({ status: "none" }),
    startDataDownload: async () => {
      h.calls.push(`start ${userId}`);
      return { status: "preparing", id: "dl_1", progress: 0 };
    },
    stopDataDownload: async (id: string) => {
      h.calls.push(`stop ${userId} ${id}`);
      return { status: "none" };
    },
    dataDownloadFile: async (id: string) =>
      h.files[userId]?.includes(id) ? { key: `exports/${userId}/${id}/data.zip`, name: "duck-bot-data.zip" } : null,
    listDesk: async () => h.desk,
  }),
}));
vi.mock("@duckbot/harness", async () => ({
  ...(await import("../../../../packages/harness/src/hub/errors")),
  ModelKeyMissingError: class extends Error {},
  SkillSourceError: class extends Error {},
  errorFields: () => ({}),
  logEvent: () => {},
}));

const [state, file, desk] = (
  await Promise.all([
    import("../routes/api/me.data-download"),
    import("../routes/api/me.data-download.file"),
    import("../routes/api/desk"),
  ])
).map((m) => m.Route as unknown as AnyRoute) as [AnyRoute, AnyRoute, AnyRoute];

type Handler = (ctx: { request: Request }) => Promise<Response>;
const send = (route: AnyRoute, method: string, query = "") =>
  (route.options as unknown as { server: { handlers: Record<string, Handler> } }).server.handlers[method]!({
    request: new Request(`https://duckbot.test/api${query}`),
  });
const HOUR = 3_600_000;
const signIn = (userId: string, hoursAgo = 1) =>
  (h.user = { userId, signedInAt: new Date(Date.now() - hoursAgo * HOUR) });

beforeEach(() => {
  h.calls = [];
  h.files = { user_1: ["dl_1"] };
  h.objects = new Map([["exports/user_1/dl_1/data.zip", "ZIP"]]);
  signIn("user_1");
});

it("starts, reads and stops the work of the signed-in User", async () => {
  expect(API.startDataDownload.response.parse(await (await send(state, "POST")).json())).toMatchObject({ id: "dl_1" });
  expect(await (await send(state, "GET")).json()).toEqual({ status: "none" });
  expect(await (await send(state, "DELETE", "?id=dl_1")).json()).toEqual({ status: "none" });
  expect((await send(state, "DELETE")).status).toBe(400);
  expect(h.calls).toEqual(["start user_1", "stop user_1 dl_1"]);
});

it("gives the file with headers that keep it private", async () => {
  const response = await send(file, "GET", "?id=dl_1");
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("ZIP");
  expect(Object.fromEntries(response.headers)).toMatchObject({
    "content-type": "application/zip",
    "content-length": "3",
    "content-disposition": 'attachment; filename="duck-bot-data.zip"',
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
  });
});

it("needs `Confirm it's you` for a sign-in older than one day", async () => {
  signIn("user_1", 25);
  for (const response of [await send(state, "POST"), await send(file, "GET", "?id=dl_1")]) {
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { reason: CONFIRM_SIGN_IN } });
  }
  expect(h.calls).toEqual([]);
  // The state and `Stop` give no data away.
  expect((await send(state, "GET")).status).toBe(200);
  expect((await send(state, "DELETE", "?id=dl_1")).status).toBe(200);
});

it("gives nothing to a different User, without a session, or after the file is gone", async () => {
  signIn("user_2");
  expect((await send(file, "GET", "?id=dl_1")).status).toBe(404);
  signIn("user_1");
  h.objects.clear();
  expect((await send(file, "GET", "?id=dl_1")).status).toBe(404);
  h.files = {};
  expect((await send(file, "GET", "?id=dl_1")).status).toBe(404);
  h.user = null;
  for (const [route, method] of [
    [file, "GET"],
    [state, "GET"],
    [state, "POST"],
    [state, "DELETE"],
  ] as const)
    expect((await send(route, method, "?id=dl_1")).status).toBe(401);
});

it("keeps the new Desk type from an earlier app, which cannot read it", async () => {
  h.desk = { needsYou: [], doneWhileAway: [{ type: "routine" }, { type: "data-download" }] };
  const types = async (query: string) =>
    ((await (await send(desk, "GET", query)).json()) as typeof h.desk).doneWhileAway.map((i) => i.type);
  expect(await types("")).toEqual(["routine"]);
  expect(await types("?downloads=1")).toEqual(["routine", "data-download"]);
});
