import { describe, expect, it, vi } from "vite-plus/test";
import { hasLiveChat, trackChat, closeSessionSockets, parseClientFrame, SESSION_HEADER, sessionTags } from "./ws-hub";

const run = (messages: unknown[]) =>
  JSON.stringify({ threadId: "main", runId: "r1", messages, tools: [], context: [], state: {}, forwardedProps: {} });

describe("parseClientFrame", () => {
  it("takes only the newest user message", async () => {
    const f = await parseClientFrame(
      run([
        { id: "1", role: "user", content: "old", parts: [{ type: "text", content: "old" }] },
        { id: "2", role: "assistant", content: "hi", parts: [{ type: "text", content: "hi" }] },
        { id: "3", role: "user", content: "new", parts: [{ type: "text", content: "new" }] },
      ]),
    );
    expect(f).toMatchObject({ kind: "run", threadId: "main", runId: "r1", text: "new" });
  });
  it("takes the Quote, and ignores one that it does not know", async () => {
    const quote = { messageId: "m1", author: "bot", kind: "words", text: "Friday" };
    const withQuote = (duckbotQuote: unknown, duckbot?: unknown) =>
      parseClientFrame(
        JSON.stringify({
          ...(JSON.parse(run([{ id: "1", role: "user", content: "ok", parts: [] }])) as object),
          forwardedProps: { duckbotQuote, duckbot },
        }),
      );
    expect(await withQuote(quote)).toMatchObject({ kind: "run", text: "ok", quote });
    const edit = { action: "edit", messageId: "m2" };
    expect(await withQuote(quote, edit)).toMatchObject({ action: edit, quote });
    for (const other of [{ ...quote, kind: "poll" }, { ...quote, text: "x".repeat(2_001) }, "Friday"]) {
      const frame = await withQuote(other);
      expect(frame).toMatchObject({ kind: "run", text: "ok" });
      expect(frame).not.toHaveProperty("quote");
    }
  });
  it("parses abort frames", async () => {
    expect(await parseClientFrame(JSON.stringify({ type: "abort", runId: "r1" }))).toEqual({
      kind: "abort",
      runId: "r1",
    });
  });
  it("rejects junk", async () => {
    expect((await parseClientFrame("not json")).kind).toBe("invalid");
    expect((await parseClientFrame(run([]))).kind).toBe("invalid");
  });
});

describe("sockets of a session (#226)", () => {
  const open = (sessionId?: string) =>
    new Request("https://x/ws", sessionId ? { headers: { [SESSION_HEADER]: sessionId } } : {});

  it("closes only the sockets of the sessions that ended", () => {
    const sockets = ["s_phone", "s_web", undefined, "s_phone", "s_old"].map((id) => ({
      tags: sessionTags(open(id)),
      close: vi.fn(),
    }));
    const host = { getConnections: (tag: string) => sockets.filter((s) => s.tags.includes(tag)) };
    closeSessionSockets(host, ["s_phone", "s_old"]);
    expect(sockets.map((s) => s.close.mock.calls.length)).toEqual([1, 0, 0, 1, 1]);
    expect(sockets[0]!.close).toHaveBeenCalledWith(4401, "Logged out");
  });
});

it("uses the runtime response time after hibernation and expires at 150 seconds", () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "WebSocketRequestResponsePair",
    class {
      constructor(
        readonly request: string,
        readonly response: string,
      ) {}
    },
  );
  try {
    const ctx = {
      setWebSocketAutoResponse: vi.fn(),
      getWebSocketAutoResponseTimestamp: vi.fn((): Date | null => null),
    };
    const setState = vi.fn();
    trackChat(ctx as never, { setState } as never);
    expect(ctx.setWebSocketAutoResponse).toHaveBeenCalledWith({ request: "duckbot.ping", response: "duckbot.pong" });
    expect(setState).toHaveBeenCalledWith({ connectedAt: Date.now() });
    const restored = { readyState: 1, state: setState.mock.calls[0]![0] };
    const live = () => hasLiveChat(ctx as never, [restored] as never);
    vi.advanceTimersByTime(149_999);
    expect(live()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(live()).toBe(false);
    ctx.getWebSocketAutoResponseTimestamp.mockReturnValue(new Date());
    expect(live()).toBe(true);
    expect(ctx.getWebSocketAutoResponseTimestamp).toHaveBeenCalledWith(restored);
    vi.advanceTimersByTime(150_000);
    expect(live()).toBe(false);
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
