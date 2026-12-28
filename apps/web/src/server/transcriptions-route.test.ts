import { MAX_AUDIO_BYTES } from "@duckbot/domain";
import { beforeEach, expect, it, vi } from "vite-plus/test";

const h = vi.hoisted(() => ({ session: { userId: "user_1" } as { userId: string } | null, transcribe: vi.fn() }));
vi.mock("./auth", () => ({ getSession: () => h.session }));
vi.mock("./bots", () => {
  class NotFoundError extends Error {}
  return {
    NotFoundError,
    botBySlug: async (user: string, slug: string) => {
      if (user !== "user_1" || slug !== "cos") throw new NotFoundError();
      return { stub: { transcribe: h.transcribe } };
    },
  };
});
vi.mock("@duckbot/harness", async () => ({
  ...(await import("../../../../packages/harness/src/hub/errors")),
  ...(await import("../../../../packages/harness/src/observability/log")),
  ModelKeyMissingError: class extends Error {},
  SkillSourceError: class extends Error {},
}));

const { Route } = await import("../routes/api/bots.$bot.transcriptions");
type Handler = (ctx: { request: Request; params: { bot: string } }) => Promise<Response>;
const handlers = (Route.options as unknown as { server: { handlers: Record<string, Handler> } }).server.handlers;

const post = (body: BodyInit, { type = "audio/webm;codecs=opus", bot = "cos" } = {}) =>
  handlers.POST!({
    request: new Request("https://duckbot.test/x", {
      method: "POST",
      headers: { "content-type": type },
      body,
      duplex: "half",
    } as RequestInit),
    params: { bot },
  });

beforeEach(() => {
  h.session = { userId: "user_1" };
  h.transcribe.mockReset().mockResolvedValue({ text: "Move the meeting" });
  for (const level of ["log", "info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {});
});

it("gives the audio to the Bot of the User, and returns the words", async () => {
  const res = await post("voice");
  expect([res.status, await res.json()]).toEqual([200, { text: "Move the meeting" }]);
  const [audio, mime] = h.transcribe.mock.lastCall!;
  expect([new TextDecoder().decode(audio), mime]).toEqual(["voice", "audio/webm"]);
  const logs = JSON.stringify([vi.mocked(console.info).mock.calls, vi.mocked(console.warn).mock.calls]);
  expect(logs).not.toMatch(/voice|Move the meeting/);
});

it("refuses a request without a session, and a Bot of another User", async () => {
  expect((await post("voice", { bot: "other" })).status).toBe(404);
  h.session = null;
  expect((await post("voice")).status).toBe(401);
  expect(h.transcribe).not.toHaveBeenCalled();
});

it("refuses another format, and stops the upload above 25 MB", async () => {
  expect((await post("<p>", { type: "text/html" })).status).toBe(400);
  let sent = 0;
  const endless = new ReadableStream<Uint8Array>({
    pull(controller) {
      sent += 5_000_000;
      controller.enqueue(new Uint8Array(5_000_000));
    },
  });
  const res = await post(endless);
  expect([res.status, ((await res.json()) as { error: { message: string } }).error.message]).toEqual([
    400,
    "The recording is above 25 MB.",
  ]);
  expect(sent).toBeLessThan(MAX_AUDIO_BYTES * 2);
  expect(h.transcribe).not.toHaveBeenCalled();
});
