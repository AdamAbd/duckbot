// @vitest-environment jsdom
import { withChatPosition } from "@duckbot/data";
import { useChat } from "@tanstack/ai-react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { useReconnectWarning } from "./chat-screen";
import { BotSocket } from "./bot-socket";
import { useBotChat } from "./use-bot-chat";
import { NavigationProvider } from "../../navigation";
import { Providers, fakeClient } from "../settings/test-utils";

const NAVIGATION = { pathname: "/", search: {}, hash: "", navigate: () => {}, back: () => {} };

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeWebSocket.instances.push(this);
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  push(chunk: unknown) {
    this.onmessage?.({ data: JSON.stringify(chunk) });
  }
}

const api = {
  chatSocketUrl: (bot: string, ticket?: string) => `ws://test/api/bots/${bot}/ws${ticket ? `?ticket=${ticket}` : ""}`,
  wsTicket: vi.fn(async () => ({ ticket: "t1", expiresAt: "" })),
};

function socket(bearer = false) {
  return new BotSocket({
    api,
    bot: "chief-of-staff",
    bearer,
    WebSocketImpl: FakeWebSocket as unknown as typeof WebSocket,
    backoff: [1],
  });
}

const run = (runId: string, messageId: string, text: string) => [
  { type: "RUN_STARTED", runId, threadId: "main" },
  { type: "TEXT_MESSAGE_START", messageId, role: "assistant" },
  { type: "TEXT_MESSAGE_CONTENT", messageId, delta: text },
  { type: "TEXT_MESSAGE_END", messageId },
  { type: "RUN_FINISHED", runId, threadId: "main" },
];

afterEach(() => {
  FakeWebSocket.instances = [];
});

describe("BotSocket", () => {
  it("pings only after server support and stops when the chat closes", async () => {
    const s = socket();
    s.start();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));
    const ws = FakeWebSocket.instances[0]!;
    vi.useFakeTimers();
    try {
      ws.open();
      ws.push({ type: "CUSTOM", name: "duckbot.hello", value: { activeTurns: [] } });
      vi.advanceTimersByTime(60_000);
      expect(ws.sent).toEqual([]);
      ws.push({ type: "CUSTOM", name: "duckbot.hello", value: { activeTurns: [], presence: true } });
      vi.advanceTimersByTime(60_000);
      expect(ws.sent).toEqual(["duckbot.ping", "duckbot.ping"]);
      s.stop();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      s.stop();
      vi.useRealTimers();
    }
  });

  it("closes an Android socket that finishes opening after the phone goes to the background", async () => {
    const chat = socket(true);
    chat.start();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));
    const late = FakeWebSocket.instances[0]!;
    chat.stop();
    // React Native registers the native socket only at open. An earlier close can miss it.
    late.open();
    expect(late.readyState).toBe(3);
    expect(late.sent).toEqual([]);
    expect(chat.status).toBe("closed");
  });

  it("queues frames until open and sends only the newest user message", async () => {
    const s = socket();
    s.start();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));
    s.sendText({ text: "hello" });
    const ws = FakeWebSocket.instances[0]!;
    expect(ws.sent).toHaveLength(0);
    ws.open();
    expect(ws.sent).toHaveLength(1);
    const frame = JSON.parse(ws.sent[0]!) as { messages: Array<{ content: string }>; threadId: string };
    expect(frame.threadId).toBe("main");
    expect(frame.messages).toEqual([expect.objectContaining({ role: "user", content: "hello" })]);
    s.stop();
  });

  it("uses a single-use ticket for bearer clients", async () => {
    const s = socket(true);
    s.start();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));
    expect(FakeWebSocket.instances[0]!.url).toContain("?ticket=t1");
    s.stop();
  });

  it("unwraps mirrored run chunks, drops replay duplicates, and asks for a replay on hello", async () => {
    const s = socket();
    const seen: string[] = [];
    const iter = s.subscribe()[Symbol.asyncIterator]();
    s.start();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));
    const ws = FakeWebSocket.instances[0]!;
    ws.open();
    ws.push({
      type: "CUSTOM",
      name: "duckbot.run-chunk",
      value: { runId: "r1", seq: 1, chunk: { type: "RUN_STARTED", runId: "r1" } },
    });
    ws.push({
      type: "CUSTOM",
      name: "duckbot.run-chunk",
      value: { runId: "r1", seq: 1, chunk: { type: "RUN_STARTED", runId: "r1" } },
    });
    ws.push({ type: "CUSTOM", name: "duckbot.hello", value: { activeTurns: [{ runId: "r1", status: "working" }] } });
    for (let i = 0; i < 2; i++) seen.push(((await iter.next()).value as { type: string }).type);
    expect(seen).toEqual(["RUN_STARTED", "CUSTOM"]);
    expect(JSON.parse(ws.sent.at(-1)!)).toEqual({ type: "duckbot.sync", runId: "r1", afterSeq: 1 });
    s.stop();
  });

  // The page loads during a reply: live chunks can arrive before the replay of the first part (#141).
  it.each(["before", "after"])("shows the full reply when a live chunk arrives %s hello", async (order) => {
    const s = socket();
    const seqs: number[] = [];
    s.onChunk((chunk) => {
      if (chunk.type === "TEXT_MESSAGE_CONTENT") seqs.push(Number(chunk.delta));
    });
    s.start();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));
    const ws = FakeWebSocket.instances[0]!;
    ws.open();
    const send = (seq: number) =>
      ws.push({
        type: "CUSTOM",
        name: "duckbot.run-chunk",
        value: { runId: "r1", seq, chunk: { type: "TEXT_MESSAGE_CONTENT", messageId: "m1", delta: String(seq) } },
      });
    if (order === "before") send(3);
    ws.push({ type: "CUSTOM", name: "duckbot.hello", value: { activeTurns: [{ runId: "r1", status: "working" }] } });
    expect(JSON.parse(ws.sent.at(-1)!)).toEqual({ type: "duckbot.sync", runId: "r1", afterSeq: 0 });
    send(4);
    // The replay has each saved chunk. Then the live chunks continue.
    for (const seq of [1, 2, 3, 4, 5]) send(seq);
    expect(seqs).toEqual([1, 2, 3, 4, 5]);
    s.stop();
  });

  it("delays the warning and sends a queued message once across repeated reconnects", async () => {
    vi.useFakeTimers();
    const s = socket();
    const hook = renderHook((lost: boolean) => useReconnectWarning(lost), { initialProps: false });
    const off = s.onStatus((status) => hook.rerender(status === "reconnecting"));
    try {
      s.start();
      FakeWebSocket.instances[0]!.open();
      FakeWebSocket.instances[0]!.close();
      s.sendText({ text: "send once", threadId: "main" });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1499);
      });
      expect(hook.result.current).toBe(false);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(hook.result.current).toBe(true);
      FakeWebSocket.instances[1]!.open();
      expect(hook.result.current).toBe(false);
      FakeWebSocket.instances[1]!.close();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5);
      });
      FakeWebSocket.instances[2]!.open();
      expect(FakeWebSocket.instances.flatMap((ws) => ws.sent).filter((f) => f.includes("send once"))).toHaveLength(1);
    } finally {
      off();
      s.stop();
      hook.unmount();
      vi.useRealTimers();
    }
  });

  describe("deliver", () => {
    const start = async () => {
      const s = socket();
      s.start();
      await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));
      return s;
    };
    const at = async (count: number) => {
      await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(count));
      return FakeWebSocket.instances[count - 1]!;
    };
    const saved = (runId: string) => ({
      type: "CUSTOM",
      name: "duckbot.thread-updated",
      value: { threadId: "main", messageId: `usr_${runId}` },
    });
    const runs = (ws: FakeWebSocket) => ws.sent.map((f) => (JSON.parse(f) as { runId: string }).runId);

    it("sends a message again with the same run id until the server has it", async () => {
      const s = await start();
      const first = await at(1);
      first.open();
      const done = vi.fn();
      void s.deliver({ runId: "r1", text: "One" }).then(done);
      const unsent = s.deliver({ runId: "r2", text: "Two" });
      expect(runs(first)).toEqual(["r1", "r2"]);
      // The socket closes, and nobody knows if the messages arrived.
      first.close();
      const second = await at(2);
      second.open();
      expect(runs(second)).toEqual(["r1", "r2"]);
      await act(async () => second.push(saved("r1")));
      expect(done).toHaveBeenCalledOnce();
      second.close();
      const third = await at(3);
      third.open();
      expect(runs(third)).toEqual(["r2"]);
      s.discard();
      await expect(unsent).rejects.toThrow("Signed out.");
    });

    it("sends the message after the User left the chat, and then closes the socket", async () => {
      const s = await start();
      const done = s.deliver({ runId: "r1", text: "Keep me" });
      s.leave();
      const ws = await at(1);
      ws.open();
      expect(runs(ws)).toEqual(["r1"]);
      expect(ws.readyState).toBe(1);
      ws.push(saved("r1"));
      await done;
      expect(ws.readyState).toBe(3);
      expect(s.status).toBe("closed");
    });

    it("opens the socket again for a message that is ready after the User left", async () => {
      const s = await start();
      s.leave();
      const done = s.deliver({ runId: "r1", text: "Late" });
      const ws = await at(2);
      ws.open();
      ws.push(saved("r1"));
      await done;
      expect(s.status).toBe("closed");
    });

    it("tells why the server refuses a message", async () => {
      const s = await start();
      const ws = await at(1);
      ws.open();
      const done = s.deliver({ runId: "r1", text: "Too long" });
      ws.push({
        type: "RUN_ERROR",
        code: "bad_request",
        message: "This message is too long.",
        metadata: { refusedRunId: "r1" },
      });
      await expect(done).rejects.toThrow("This message is too long.");
      s.stop();
    });

    it("sends nothing after sign-out", async () => {
      let signedIn = true;
      const s = new BotSocket({
        api,
        bot: "chief-of-staff",
        bearer: false,
        WebSocketImpl: FakeWebSocket as unknown as typeof WebSocket,
        backoff: [1],
        maySend: () => signedIn,
      });
      s.start();
      const ws = await at(1);
      ws.open();
      const done = s.deliver({ runId: "r1", text: "Private" });
      signedIn = false;
      ws.close();
      await expect(done).rejects.toThrow();
      expect(FakeWebSocket.instances).toHaveLength(1);
    });
  });

  it("tells why the server closed the socket", () => {
    const onClosed = vi.fn();
    const s = new BotSocket({
      api,
      bot: "chief-of-staff",
      bearer: false,
      WebSocketImpl: FakeWebSocket as unknown as typeof WebSocket,
      onClosed,
    });
    s.start();
    const close = () => {
      const { onclose } = FakeWebSocket.instances.at(-1)!;
      (onclose as unknown as (event: { code: number }) => void)({ code: 4401 });
    };
    return vi
      .waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(0))
      .then(() => {
        close();
        s.stop();
        expect(onClosed).toHaveBeenCalledExactlyOnceWith({ code: 4401 });
      });
  });

  it("reconnects after a drop", async () => {
    const s = socket();
    const statuses: string[] = [];
    s.onStatus((x) => statuses.push(x));
    s.start();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));
    FakeWebSocket.instances[0]!.open();
    FakeWebSocket.instances[0]!.close();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(2));
    FakeWebSocket.instances[1]!.open();
    expect(statuses).toContain("reconnecting");
    expect(s.status).toBe("open");
    s.stop();
  });

  it("feeds useChat with runs started elsewhere (live subscription)", async () => {
    const s = socket();
    const connection = s.connection();
    s.start();
    const events: string[] = [];
    const { result, unmount } = renderHook(() =>
      useChat({ connection, threadId: "main", live: true, onCustomEvent: (name) => events.push(name) }),
    );
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));
    const ws = FakeWebSocket.instances[0]!;
    act(() => ws.open());
    await act(async () => {
      for (const [i, c] of run("r9", "m9", "Echo: from the other tab").entries()) {
        ws.push({ type: "CUSTOM", name: "duckbot.run-chunk", value: { runId: "r9", seq: i + 1, chunk: c } });
      }
      ws.push({ type: "CUSTOM", name: "duckbot.thread-updated", value: { threadId: "main", messageId: "m9" } });
    });
    await waitFor(() => {
      const last = result.current.messages.at(-1);
      expect(last?.id).toBe("m9");
      expect(JSON.stringify(last?.parts)).toContain("Echo: from the other tab");
    });
    await waitFor(() => expect(events).toContain("duckbot.thread-updated"));
    unmount();
    s.stop();
  });

  // React runs each effect two times in StrictMode, so the socket stops and starts again (#141).
  it("streams a reply after the socket stops and starts again", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    try {
      const none = async () => [];
      const client = fakeClient({
        chatSocketUrl: api.chatSocketUrl,
        listMessages: none,
        listTurns: none,
        listApprovals: none,
      });
      const { result } = renderHook(() => useBotChat("chief-of-staff"), {
        reactStrictMode: true,
        wrapper: ({ children }) => (
          <Providers client={client}>
            <NavigationProvider value={NAVIGATION}>{children}</NavigationProvider>
          </Providers>
        ),
      });
      await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(2));
      const ws = FakeWebSocket.instances[1]!;
      act(() => ws.open());
      const push = (chunks: unknown[], from: number) =>
        act(async () => {
          for (const [i, chunk] of chunks.entries())
            ws.push({ type: "CUSTOM", name: "duckbot.run-chunk", value: { runId: "r1", seq: from + i, chunk } });
        });
      const text = () => JSON.stringify(result.current.input.overlay.at(-1)?.parts);
      await push(run("r1", "m1", "First").slice(0, 3), 1);
      await waitFor(() => expect(text()).toContain('"First"'));
      await push([{ type: "TEXT_MESSAGE_CONTENT", messageId: "m1", delta: " second" }], 4);
      await waitFor(() => expect(text()).toContain('"First second"'));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // A chat that the User opens again shows its messages from the cache. The socket sends only new events.
  it("loads a message that came before the socket opened", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    try {
      const none = async () => [];
      let stored: unknown[] = [];
      const client = fakeClient({
        chatSocketUrl: api.chatSocketUrl,
        listMessages: async () => stored,
        listTurns: none,
        listApprovals: none,
      });
      const { result } = renderHook(() => useBotChat("chief-of-staff"), {
        wrapper: ({ children }) => (
          <Providers client={client}>
            <NavigationProvider value={NAVIGATION}>{children}</NavigationProvider>
          </Providers>
        ),
      });
      await waitFor(() => expect(result.current.load).toBe("ready"));
      stored = [{ id: "m1", role: "user", parts: [{ type: "text", content: "Hi" }], runId: "r1", createdAt: "" }];
      act(() => {
        const ws = FakeWebSocket.instances.at(-1)!;
        ws.open();
        ws.push({ type: "CUSTOM", name: "duckbot.hello", value: { activeTurns: [] } });
      });
      await waitFor(() => expect(result.current.input.messages.map((m) => m.id)).toEqual(["m1"]));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

it("requests one page per scroll and keeps old changes out of the newest page", async () => {
  vi.stubGlobal("WebSocket", FakeWebSocket);
  const row = (seq: number) => ({
    id: "m" + seq,
    seq,
    role: "user",
    threadId: "main",
    parts: [],
    createdAt: "2026-12-01T00:00:00.000Z",
  });
  const listMessages = vi.fn(async (_bot: string, _thread: string, page: string) =>
    withChatPosition(page === "latest" ? [{ ...row(51), hasOlder: true }] : [row(1), row(2)], 1),
  );
  const listTurns = vi.fn(async () => withChatPosition([], 1));
  const client = fakeClient({
    chatSocketUrl: api.chatSocketUrl,
    listMessages,
    listTurns,
    listApprovals: async () => [],
  });
  const { result } = renderHook(() => useBotChat("chief-of-staff"), {
    wrapper: ({ children }) => (
      <Providers client={client}>
        <NavigationProvider value={NAVIGATION}>{children}</NavigationProvider>
      </Providers>
    ),
  });
  await waitFor(() => expect(result.current.load).toBe("ready"));
  const ws = FakeWebSocket.instances.at(-1)!;
  act(() => ws.open());
  const ids = () => result.current.input.messages.map((m) => m.id);
  const change = (seq: number, position: number) =>
    act(() =>
      ws.push({
        type: "CUSTOM",
        name: "duckbot.thread-updated",
        value: {
          threadId: "main",
          messageId: "m" + seq,
          change: {
            previous: position - 1,
            position,
            message: { ...row(seq), reactions: [{ author: "user", emoji: "👍" }] },
          },
        },
      }),
    );
  change(1, 2);
  expect(ids()).toEqual(["m51"]);
  act(() => {
    result.current.history.older();
    result.current.history.older();
  });
  await waitFor(() => expect(ids()).toEqual(["m1", "m2", "m51"]));
  change(2, 3);
  await waitFor(() => expect(result.current.input.messages[1]?.reactions?.[0]?.emoji).toBe("👍"));
  expect(listMessages.mock.calls.map((c) => c[2])).toEqual(["latest", "before:51"]);
  expect(listTurns).toHaveBeenCalledTimes(2);
  act(() => ws.push({ type: "CUSTOM", name: "duckbot.hello", value: { activeTurns: [], position: 3 } }));
  act(() =>
    ws.push({
      type: "CUSTOM",
      name: "duckbot.thread-updated",
      value: {
        threadId: "main",
        messageId: "m1",
        removed: { messageIds: ["m2"], runIds: [] },
        change: { previous: 3, position: 4, message: { ...row(1), parts: [{ type: "text", content: "Edited" }] } },
      },
    }),
  );
  await waitFor(() => expect(ids()).toEqual(["m1", "m51"]));
  expect(result.current.input.messages[0]?.parts).toEqual([{ type: "text", content: "Edited" }]);
  expect(listMessages).toHaveBeenCalledTimes(2);
  change(52, 6);
  await waitFor(() => expect(listMessages).toHaveBeenCalledTimes(3));
  expect(listMessages.mock.calls.at(-1)?.[2]).toBe("latest");
  vi.unstubAllGlobals();
});
