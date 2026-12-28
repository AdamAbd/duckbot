import type { SubscribeConnectionAdapter } from "@tanstack/ai-client";
import { DUCKBOT_EVENTS, editForwardedProps, retryForwardedProps, syncFrame, type ApiClient } from "@duckbot/data";
import type { Quote } from "@duckbot/domain";
import type { OutgoingMessage } from "./chat-uploads";

/**
 * One persistent chat socket to a Bot's `BotAgent` DO (packages/data/src/ws.ts).
 *
 * - Opens on mount, not on the first send: the server sends `duckbot.*` sync events (hello,
 *   turn status, Approvals, steer) to every socket of the Bot.
 * - Reconnects with backoff. On `duckbot.hello` it asks for a replay of each active turn
 *   (`duckbot.sync`) from the last chunk it saw, so a dropped stream resumes without duplicates.
 * - Unwraps `duckbot.run-chunk` (a run started on another Surface, or a replay) into plain
 *   AG-UI chunks, so `useChat` streams every run of the thread the same way.
 * - Bearer clients (Desktop, mobile) get a single-use ticket before each connect.
 *
 * `connection()` is the `SubscribeConnectionAdapter` for `useChat({ connection, live: true })`.
 */

export type SocketStatus = "connecting" | "open" | "reconnecting" | "closed";

type Chunk = Record<string, unknown> & { type: string };

interface Sink {
  push(chunk: Chunk): void;
  end(): void;
}

export interface BotSocketOptions {
  api: Pick<ApiClient, "chatSocketUrl" | "wsTicket">;
  bot: string;
  /** Bearer clients fetch a single-use ticket before each connect. */
  bearer: boolean;
  WebSocketImpl?: typeof WebSocket;
  /** Backoff steps in ms. */
  backoff?: readonly number[];
}

export interface SendTextInput {
  text: string;
  threadId?: string;
  runId?: string;
  forwardedProps?: Record<string, unknown>;
}

const DEFAULT_BACKOFF = [250, 500, 1000, 2000, 4000, 5000] as const;

export function newId(prefix: string): string {
  const uuid =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  return `${prefix}_${uuid}`;
}

/** AG-UI RunAgentInput with only the newest user message (the server keeps the history). */
export function runFrame(input: SendTextInput & { resume?: unknown[]; parentRunId?: string }): string {
  const id = newId("msg");
  return JSON.stringify({
    threadId: input.threadId ?? "main",
    runId: input.runId ?? newId("run"),
    ...(input.parentRunId ? { parentRunId: input.parentRunId } : {}),
    ...(input.resume ? { resume: input.resume } : {}),
    messages: [{ id, role: "user", content: input.text, parts: [{ type: "text", content: input.text }] }],
    tools: [],
    context: [],
    state: {},
    forwardedProps: input.forwardedProps ?? {},
  });
}

const quoteProps = (quote: Quote | undefined) => (quote ? { duckbotQuote: quote } : {});

/** Tells the Bot in which Project a Coding Agent works, and what the message replies to. */
export function messageProps({ project, quote }: Pick<OutgoingMessage, "project" | "quote">): Record<string, unknown> {
  return { ...(project ? { duckbot: { action: "project", ...project } } : {}), ...quoteProps(quote) };
}

function lastUserText(messages: ReadonlyArray<unknown>): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as { role?: string; content?: unknown; parts?: Array<{ type?: string; content?: unknown }> };
    if (m.role !== "user") continue;
    if (typeof m.content === "string") return m.content;
    return (m.parts ?? [])
      .filter((p) => p.type === "text" && typeof p.content === "string")
      .map((p) => p.content as string)
      .join("");
  }
  return "";
}

export class BotSocket {
  private ws: WebSocket | null = null;
  private stopped = false;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly sinks = new Set<Sink>();
  private readonly statusListeners = new Set<(s: SocketStatus) => void>();
  private readonly outbox: string[] = [];
  /** Last chunk seq seen per run (server `turn_chunks.seq`), for `duckbot.sync` replays. */
  private readonly seen = new Map<string, number>();
  /** Raw chunks arrive without seq: count them from their RUN_STARTED. */
  private rawRun: string | null = null;
  /** Assistant message id → run id (the thread model places streaming messages by run). */
  private readonly messageRuns = new Map<string, string>();
  private readonly chunkListeners = new Set<(chunk: Chunk, runId: string | null) => void>();
  status: SocketStatus = "connecting";

  constructor(private readonly options: BotSocketOptions) {}

  start(): void {
    this.stopped = false;
    if (!this.ws) void this.connect();
  }

  /**
   * Close the socket. `start()` can open it again, so the subscribers stay: only their own abort
   * signal ends them. `useChat` does not subscribe again after React repeats the effects (StrictMode).
   */
  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.setStatus("closed");
  }

  /** Every AG-UI chunk after unwrapping, with its run id when known. */
  onChunk(listener: (chunk: Chunk, runId: string | null) => void): () => void {
    this.chunkListeners.add(listener);
    return () => this.chunkListeners.delete(listener);
  }

  /** Run id of a streamed assistant message. */
  runOf(messageId: string): string | null {
    return this.messageRuns.get(messageId) ?? null;
  }

  onStatus(listener: (s: SocketStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  /** Every chunk of the thread: AG-UI run chunks (own and unwrapped mirrors) and `duckbot.*` CUSTOM events. */
  subscribe(signal?: AbortSignal): AsyncIterable<Chunk> {
    const queue: Chunk[] = [];
    let wake: (() => void) | null = null;
    let ended = false;
    const sink: Sink = {
      push(chunk) {
        queue.push(chunk);
        wake?.();
      },
      end() {
        ended = true;
        wake?.();
      },
    };
    this.sinks.add(sink);
    const remove = () => this.sinks.delete(sink);
    signal?.addEventListener("abort", () => sink.end(), { once: true });
    return {
      [Symbol.asyncIterator]: async function* () {
        try {
          while (true) {
            const next = queue.shift();
            if (next) {
              yield next;
              continue;
            }
            if (ended || signal?.aborted) return;
            await new Promise<void>((resolve) => (wake = resolve));
            wake = null;
          }
        } finally {
          remove();
        }
      },
    };
  }

  /** A new User message (or a steer while the Bot works; the server decides). Returns the run id. */
  sendText(input: SendTextInput): string {
    const runId = input.runId ?? newId("run");
    this.sendRaw(runFrame({ ...input, runId }));
    return runId;
  }

  retry(threadId = "main"): string {
    return this.sendText({ text: "", threadId, forwardedProps: retryForwardedProps() });
  }

  /** The message keeps only the Quote that comes here. */
  edit(messageId: string, text: string, quote?: Quote, threadId = "main"): string {
    const forwardedProps = { ...editForwardedProps(messageId), ...quoteProps(quote) };
    return this.sendText({ text, threadId, forwardedProps });
  }

  abort(runId: string): void {
    this.sendRaw(JSON.stringify({ type: "abort", runId }));
  }

  /** `useChat` connection. Sends go out as RunFrames with only the newest user message. */
  connection(): SubscribeConnectionAdapter {
    return {
      subscribe: (signal) => this.subscribe(signal) as AsyncIterable<never>,
      send: async (messages, data, _signal, runContext) => {
        this.sendRaw(
          runFrame({
            text: lastUserText(messages),
            threadId: runContext.threadId,
            runId: runContext.runId,
            ...(runContext.parentRunId ? { parentRunId: runContext.parentRunId } : {}),
            ...(runContext.resume ? { resume: runContext.resume } : {}),
            forwardedProps: { ...runContext.forwardedProps, ...data },
          }),
        );
      },
      cancelRun: async ({ runId }) => this.abort(runId),
    };
  }

  private sendRaw(frame: string): void {
    if (this.ws && this.ws.readyState === 1) this.ws.send(frame);
    else this.outbox.push(frame);
  }

  private setStatus(status: SocketStatus): void {
    if (this.status === status) return;
    this.status = status;
    for (const l of this.statusListeners) l(status);
  }

  private async connect(): Promise<void> {
    const { api, bot, bearer } = this.options;
    let url: string;
    try {
      url = bearer ? api.chatSocketUrl(bot, (await api.wsTicket(bot)).ticket) : api.chatSocketUrl(bot);
    } catch {
      this.scheduleReconnect();
      return;
    }
    if (this.stopped) return;
    const Impl = this.options.WebSocketImpl ?? WebSocket;
    const ws = new Impl(url);
    this.ws = ws;
    ws.onopen = () => {
      if (ws !== this.ws) return;
      this.attempt = 0;
      this.setStatus("open");
      for (const frame of this.outbox.splice(0)) ws.send(frame);
    };
    ws.onmessage = (event: MessageEvent) => {
      if (ws !== this.ws) return;
      this.receive(String(event.data));
    };
    ws.onclose = () => {
      if (ws !== this.ws) return;
      this.ws = null;
      if (!this.stopped) this.scheduleReconnect();
    };
    ws.onerror = () => {
      // `onclose` follows and schedules the reconnect.
    };
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    this.setStatus(this.status === "connecting" && this.attempt === 0 ? "connecting" : "reconnecting");
    const steps = this.options.backoff ?? DEFAULT_BACKOFF;
    const delay = steps[Math.min(this.attempt, steps.length - 1)] ?? 5000;
    this.attempt += 1;
    if (this.attempt > 1) this.setStatus("reconnecting");
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.connect();
    }, delay);
  }

  /** Visible for tests. */
  receive(raw: string): void {
    let chunk: Chunk;
    try {
      chunk = JSON.parse(raw) as Chunk;
    } catch {
      return;
    }
    if (!chunk || typeof chunk.type !== "string") return;
    if (chunk.type === "CUSTOM" && chunk.name === DUCKBOT_EVENTS.runChunk) {
      const value = chunk.value as { runId?: string; seq?: number; chunk?: Chunk } | undefined;
      if (!value?.runId || typeof value.seq !== "number" || !value.chunk) return;
      const last = this.seen.get(value.runId) ?? 0;
      // Take only the next chunk. An older one is a duplicate. A newer one came before the replay that
      // `duckbot.hello` starts, and that replay has it too: taking it now would drop the chunks between.
      if (value.seq !== last + 1) return;
      this.seen.set(value.runId, value.seq);
      this.emit(value.chunk, value.runId);
      return;
    }
    if (chunk.type === "CUSTOM" && chunk.name === DUCKBOT_EVENTS.hello) {
      const turns = (chunk.value as { activeTurns?: Array<{ runId: string; status: string }> })?.activeTurns ?? [];
      for (const t of turns) {
        if (t.status === "working") this.sendRaw(syncFrame(t.runId, this.seen.get(t.runId) ?? 0));
      }
      this.emit(chunk, null);
      return;
    }
    if (chunk.type !== "CUSTOM") {
      // A raw chunk of a run this socket started: count it like the server seq.
      if (chunk.type === "RUN_STARTED" && typeof chunk.runId === "string") this.rawRun = chunk.runId;
      const runId = typeof chunk.runId === "string" ? chunk.runId : this.rawRun;
      if (runId) this.seen.set(runId, (this.seen.get(runId) ?? 0) + 1);
      this.emit(chunk, runId);
      return;
    }
    this.emit(chunk, null);
  }

  private emit(chunk: Chunk, runId: string | null): void {
    if (runId && typeof chunk.messageId === "string" && !this.messageRuns.has(chunk.messageId)) {
      this.messageRuns.set(chunk.messageId, runId);
    }
    for (const l of this.chunkListeners) l(chunk, runId);
    for (const s of this.sinks) s.push(chunk);
  }
}
