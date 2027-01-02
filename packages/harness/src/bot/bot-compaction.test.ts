import * as schema from "@duckbot/db/bot-agent";
import { botAgentName, DEFAULT_THREAD_ID, type PutDeskItemInput } from "@duckbot/domain";
import { EventType, type ModelMessage, type StreamChunk, type TextOptions } from "@tanstack/ai";
import { fakeText } from "@tanstack/ai/testing";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/durable-sqlite";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { backupPage, pause, resume } from "../account/backup";
import type { HarnessEnv } from "../env";
import { fakeDoStorage } from "../testing/do-sqlite";
import { MAX_HISTORY_TOKENS, messageTokens } from "../turn/compact-history";
import type { TurnModel } from "../turn/run-turn";

const PRIVATE = "the red house on Elm street";

const stubs = vi.hoisted(() => ({
  get: (_namespace: unknown, _name: string): unknown => undefined,
}));

vi.mock("../rpc", () => ({
  agentStub: async (namespace: unknown, name: string) => stubs.get(namespace, name),
}));
vi.mock("agents", () => ({
  Agent: class {
    name = "";
    constructor(
      readonly ctx: { storage: unknown },
      readonly env: unknown,
    ) {}
    broadcast() {}
    getConnection() {
      return undefined;
    }
    getConnections() {
      return [];
    }
    keepAliveWhile<T>(work: () => Promise<T>) {
      return work();
    }
    async schedule() {
      return { id: "sch_1" };
    }
    async listSchedules() {
      return [];
    }
    async getSchedules() {
      return [];
    }
    async cancelSchedule() {
      return true;
    }
    async destroy() {
      await (this.ctx.storage as { deleteAll?: () => Promise<void> }).deleteAll?.();
    }
  },
}));

const { BotAgent } = await import("./bot-agent");

afterEach(() => vi.restoreAllMocks());

function fake<T extends object>(methods: T): T {
  return new Proxy(methods, {
    get: (target, key) => (key === "then" ? undefined : (Reflect.get(target, key) ?? (async () => undefined))),
  });
}

function spyLogs() {
  const lines: string[] = [];
  for (const level of ["info", "warn", "error"] as const)
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void lines.push(String(args[0])));
  return {
    lines,
    event: (name: string) => lines.map((l) => JSON.parse(l)).filter((l) => l.event === name),
  };
}

/** Share of `prev` (in serialized characters) that matches `next` byte-for-byte from index 0. */
function stablePrefixShare(prev: readonly ModelMessage[], next: readonly ModelMessage[]): number {
  let matched = 0;
  let total = 0;
  for (let i = 0; i < prev.length; i += 1) {
    const a = JSON.stringify(prev[i]);
    total += a.length;
    if (i < next.length && matched === total - a.length && JSON.stringify(next[i]) === a) {
      matched += a.length;
    }
  }
  return total === 0 ? 1 : matched / total;
}

const tokensOf = (messages: readonly ModelMessage[]) => messages.reduce((sum, m) => sum + messageTokens(m), 0);

function assertValidModelMessages(messages: ReadonlyArray<ModelMessage>): void {
  const seenCalls = new Set<string>();
  const seenResults = new Set<string>();
  for (const m of messages) {
    if (m.role === "assistant") {
      for (const call of m.toolCalls ?? []) seenCalls.add(call.id);
    } else if (m.role === "tool") {
      expect(m.toolCallId).toBeTruthy();
      expect(seenCalls.has(m.toolCallId!), `Orphan tool result: ${m.toolCallId}`).toBe(true);
      seenResults.add(m.toolCallId!);
    }
  }
  for (const id of seenCalls) {
    expect(seenResults.has(id), `Orphan tool call: ${id}`).toBe(true);
  }
}

type ScriptedResponse =
  | { text: string }
  | { toolCalls: Array<{ id?: string; name: string; input: unknown }> }
  | { error: string; code?: string };

function setup(existingStorage?: ReturnType<typeof fakeDoStorage>) {
  const storage = existingStorage ?? fakeDoStorage();
  const seen: ModelMessage[][] = [];
  const desk: PutDeskItemInput[] = [];
  let queue: ScriptedResponse[] = [];
  let modelsOverride: TurnModel[] | null = null;

  const hub = fake({
    getModelSlots: async () => ({ main: null, background: null, backup: null }),
    backgroundActive: async () => true,
    userActivity: async () => undefined,
    getTimezone: async () => "UTC",
    putDeskItem: async (item: PutDeskItemInput) => {
      desk.push(item);
    },
    setDeskItemState: async () => undefined,
    secretValuesForRedaction: async () => [],
    redactVaultValues: async (text: string) => text,
    customMcpToolsForTurn: async () => [],
    appsConfigured: async () => false,
    listApps: async () => [],
    sharedProfile: async () => ({ seeded: true, entries: [] }),
    declinedSecretNames: async () => [],
  });

  const statement = {
    bind: () => statement,
    all: async () => ({ results: [] }),
    raw: async () => [],
    first: async () => null,
    run: async () => ({ success: true }),
  };
  const env = {
    UserHub: "hub",
    DB: { prepare: () => statement, batch: async () => [] },
    R2: {
      get: async () => null,
      head: async () => null,
      put: async () => undefined,
      delete: async () => undefined,
    },
    ENVIRONMENT: "test",
    ECHO_MODEL: "on",
  } as unknown as HarnessEnv;
  stubs.get = () => hub;

  function makeAdapter(responses: () => ScriptedResponse[]) {
    const adapter = fakeText();
    const stream = adapter.chatStream.bind(adapter);
    adapter.chatStream = (options: TextOptions) => {
      seen.push(structuredClone(options.messages) as ModelMessage[]);
      const next = responses().shift() ?? { text: "OK" };
      if ("error" in next) {
        return (async function* (): AsyncIterable<StreamChunk> {
          yield {
            type: EventType.RUN_ERROR,
            message: next.error,
            code: next.code ?? "error",
            timestamp: Date.now(),
          } as StreamChunk;
        })();
      }
      if ("toolCalls" in next) {
        adapter.setResponses([
          {
            toolCalls: next.toolCalls.map((c, i) => ({
              id: c.id ?? `call_${Date.now()}_${i}`,
              name: c.name,
              input: c.input,
            })),
          },
        ]);
      } else {
        adapter.setResponses([{ text: next.text }]);
      }
      return stream(options);
    };
    return adapter;
  }

  class TestBot extends BotAgent {
    protected override async createModels(): Promise<TurnModel[]> {
      if (modelsOverride) return modelsOverride;
      return [{ adapter: makeAdapter(() => queue), vendor: "openai", modelId: "gpt-6-luna", slot: "main" }];
    }
  }

  const createBot = () => {
    const b = new TestBot(
      {
        storage,
        getWebSocketAutoResponseTimestamp: () => null,
        abort: () => undefined,
      } as never,
      env,
    );
    Object.assign(b, { name: botAgentName("user_1", "bot_1") });
    b.onStart();
    return b;
  };

  let bot = createBot();
  const db = drizzle(storage as unknown as DurableObjectStorage, { schema });

  const waitForTurn = async (runId: string, timeoutMs = 4000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const t = db.select().from(schema.turns).where(eq(schema.turns.runId, runId)).get();
      if (t && t.status !== "working") return t;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`Timed out waiting for turn ${runId}`);
  };

  const sendChat = async (text: string, runId = `run_${crypto.randomUUID()}`) => {
    await bot.onMessage(
      { id: "conn_1", readyState: 1, send: () => undefined } as never,
      JSON.stringify({
        threadId: DEFAULT_THREAD_ID,
        runId,
        messages: [{ id: `m_${runId}`, role: "user", content: text }],
        tools: [],
        context: [],
        state: {},
        forwardedProps: {},
      }),
    );
    await waitForTurn(runId);
    return runId;
  };

  const seedMessages = (count: number, charsEach: number, threadId = DEFAULT_THREAD_ID) => {
    const now = Date.now();
    db.insert(schema.threads)
      .values({ id: threadId, title: null, createdAt: now, updatedAt: now })
      .onConflictDoNothing()
      .run();
    for (let i = 0; i < count; i += 1) {
      const seq = i + 1;
      const role = i % 2 === 0 ? "user" : "assistant";
      db.insert(schema.messages)
        .values({
          id: `seed_${threadId}_${seq}`,
          threadId,
          role,
          parts: [{ type: "text", content: `Msg ${seq} ${PRIVATE} ${"z".repeat(charsEach)}` }],
          kind: "normal",
          runId: role === "assistant" ? `seed_run_${seq}` : null,
          seq,
          createdAt: now + seq,
          delivery: "sent",
        })
        .run();
    }
  };

  return {
    get bot() {
      return bot;
    },
    restart() {
      bot = createBot();
      return bot;
    },
    storage,
    db,
    seen,
    sendChat,
    seedMessages,
    waitForTurn,
    setScript: (responses: ScriptedResponse[]) => {
      queue = [...responses];
    },
    setModels: (models: TurnModel[] | null) => {
      modelsOverride = models;
    },
    makeAdapter,
  };
}

describe("Stable compaction in BotAgent (#502)", () => {
  it("keeps the request start byte-for-byte identical across 40 new turns above the limit and logs only counts", async () => {
    const logs = spyLogs();
    const t = setup();
    // Seed ~135,000 tokens (180 messages * ~3,000 chars = 540,000 chars ≈ 135,000 tokens).
    t.seedMessages(180, 3_000);

    let compactedTurns = 0;
    let nonCompactedTurns = 0;
    let exactMatches = 0;

    for (let i = 0; i < 40; i += 1) {
      const beforeLogs = logs.event("turn.compacted").length;
      t.setScript([{ text: `Reply ${i}: ${"r".repeat(600)}` }]);
      await t.sendChat(`Turn ${i}: ${"q".repeat(600)}`);
      const afterLogs = logs.event("turn.compacted").length;
      const didCompact = afterLogs > beforeLogs;

      const cur = t.seen.at(-1)!;
      assertValidModelMessages(cur);
      expect(tokensOf(cur)).toBeLessThanOrEqual(MAX_HISTORY_TOKENS);

      if (i > 0) {
        const prev = t.seen.at(-2)!;
        if (didCompact) {
          compactedTurns += 1;
        } else {
          nonCompactedTurns += 1;
          expect(stablePrefixShare(prev, cur)).toBe(1);
          exactMatches += 1;
        }
      }
    }

    // Must shorten rarely (far fewer than 40 times) and keep the prefix identical on every non-compacting turn.
    expect(compactedTurns).toBeLessThanOrEqual(3);
    expect(nonCompactedTurns).toBeGreaterThanOrEqual(36);
    expect(exactMatches).toBe(nonCompactedTurns);

    // Saved record holds positions and counts only, never message text.
    const savedRow = t.db
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, `compaction:${DEFAULT_THREAD_ID}`))
      .get();
    expect(savedRow).toBeDefined();
    expect(JSON.stringify(savedRow!.value)).not.toContain(PRIVATE);
    expect(logs.lines.join("\n")).not.toContain(PRIVATE);
    expect(logs.event("turn.compacted").length).toBeGreaterThanOrEqual(1);
  });

  it("keeps the exact same prefix after the Durable Object restarts", async () => {
    spyLogs();
    const t = setup();
    t.seedMessages(180, 3_000);

    t.setScript([{ text: "Before restart " + "a".repeat(3_000) }]);
    await t.sendChat("Turn before restart " + "b".repeat(3_000));
    const before = t.seen.at(-1)!;
    const savedBeforeRestart = t.db
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, `compaction:${DEFAULT_THREAD_ID}`))
      .get()?.value;

    // Simulate DO eviction / restart over the same SQLite storage.
    t.restart();

    t.setScript([{ text: "After restart" }]);
    await t.sendChat("Turn after restart " + "c".repeat(3_000));
    const after = t.seen.at(-1)!;
    const savedAfterRestart = t.db
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, `compaction:${DEFAULT_THREAD_ID}`))
      .get()?.value;

    expect(
      stablePrefixShare(before, after),
      `savedBefore=${JSON.stringify(savedBeforeRestart)} savedAfter=${JSON.stringify(savedAfterRestart)} before[0]=${JSON.stringify(before[0])} after[0]=${JSON.stringify(after[0])}`,
    ).toBe(1);
  });

  it("recovers cleanly from a missing, corrupt, or impossible record", async () => {
    spyLogs();
    const t = setup();
    t.seedMessages(180, 3_000);

    // Write a broken/impossible compaction record.
    t.db
      .insert(schema.settings)
      .values({
        key: `compaction:${DEFAULT_THREAD_ID}`,
        value: { v: 99, firstKeptSeq: 999999, firstKeptMessageId: "does_not_exist", evictedCount: -5 },
        updatedAt: Date.now(),
      })
      .run();

    t.setScript([{ text: "Still works" }]);
    await t.sendChat("Hello after corrupt record");
    expect(tokensOf(t.seen.at(-1)!)).toBeLessThanOrEqual(MAX_HISTORY_TOKENS);
    expect(t.seen.at(-1)!.at(-1)).toMatchObject({ role: "user", content: "Hello after corrupt record" });
  });

  it("deletes the record on Bot deletion and includes it cleanly in backupPage", async () => {
    spyLogs();
    const t = setup();
    t.seedMessages(180, 3_000);
    t.setScript([{ text: "Compacted" }]);
    await t.sendChat("Trigger compaction");

    const key = `compaction:${DEFAULT_THREAD_ID}`;
    expect(t.db.select().from(schema.settings).where(eq(schema.settings.key, key)).get()).toBeDefined();

    // Backup includes settings cleanly across all pages without error.
    pause(t.storage as unknown as DurableObjectStorage, { id: "bk_1", until: Date.now() + 60_000 }, null);
    let cursor: string | undefined;
    const settingsRows: Record<string, unknown>[] = [];
    for (;;) {
      const page = await backupPage(t.storage as unknown as DurableObjectStorage, "bk_1", cursor);
      for (const tb of page.tables) {
        if (tb.name === "settings") settingsRows.push(...tb.rows);
      }
      if (!page.next) break;
      cursor = page.next;
    }
    resume(t.storage as unknown as DurableObjectStorage, "bk_1");
    expect(settingsRows.some((r) => r.key === key)).toBe(true);

    // Bot deletion drops all storage including the record.
    await t.bot.destroyBot();
    expect(
      t.storage.sql.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='settings'").toArray(),
    ).toHaveLength(0);
  });

  it("does not let a background Routine, Heartbeat, or Email Run spoil the chat compaction record", async () => {
    spyLogs();
    const t = setup();
    t.seedMessages(180, 3_000);
    t.setScript([{ text: "Chat reply" }]);
    await t.sendChat("Initial chat");

    const key = `compaction:${DEFAULT_THREAD_ID}`;
    const savedBefore = structuredClone(
      t.db.select().from(schema.settings).where(eq(schema.settings.key, key)).get()?.value,
    );
    expect(savedBefore).toBeDefined();

    // Run an Email surface run with a huge prompt — must not overwrite the main chat compaction record.
    t.setScript([{ text: "Email reply" }]);
    const emailRun = await t.bot.startSurfaceRun({
      kind: "email",
      targetId: "email_1",
      threadId: "email_thread_1",
      prompt: "Huge email " + "e".repeat(20_000),
      systemPrompt: "Email system prompt",
      meta: {},
      email: {
        name: null,
        from: "sender@example.com",
        to: "bot@example.com",
        subject: "Test",
        text: "Hello",
        cut: false,
      },
    });
    expect(emailRun.status).toBe("started");
    await t.waitForTurn(emailRun.runId);

    const savedAfter = t.db.select().from(schema.settings).where(eq(schema.settings.key, key)).get()?.value;
    expect(savedAfter).toEqual(savedBefore);

    // Group Run writes to its own thread record and never touches `main`.
    t.seedMessages(180, 3_000, "group_1");
    t.setScript([{ text: "Group reply" }]);
    const groupRun = await t.bot.startSurfaceRun({
      kind: "group",
      targetId: "group_1",
      threadId: "group_1",
      prompt: "Group question",
      systemPrompt: "Group prompt",
      meta: {},
    });
    expect(groupRun.status).toBe("started");
    await t.waitForTurn(groupRun.runId);
    expect(
      t.db.select().from(schema.settings).where(eq(schema.settings.key, "compaction:group_1")).get(),
    ).toBeDefined();
    expect(t.db.select().from(schema.settings).where(eq(schema.settings.key, key)).get()?.value).toEqual(savedBefore);
  });

  it("keeps the cut valid when a reaction is added to an evicted message or a steer message arrives", async () => {
    spyLogs();
    const t = setup();
    t.seedMessages(180, 3_000);
    t.setScript([{ text: "First reply" }]);
    await t.sendChat("First turn");
    const first = t.seen.at(-1)!;

    // Add a reaction to an already-evicted message (seq 1).
    t.db
      .insert(schema.reactions)
      .values({ messageId: `seed_${DEFAULT_THREAD_ID}_1`, author: "user", emoji: "👍", createdAt: Date.now() })
      .run();

    // Also insert a waiting steer message that will be promoted to `sent` at the end.
    t.db
      .insert(schema.messages)
      .values({
        id: "steer_1",
        threadId: DEFAULT_THREAD_ID,
        role: "user",
        parts: [{ type: "text", content: "Steer note" }],
        kind: "normal",
        runId: null,
        seq: 185,
        createdAt: Date.now(),
        delivery: "waiting",
      })
      .run();

    t.setScript([{ text: "Second reply" }]);
    await t.sendChat("Second turn");
    const second = t.seen.at(-1)!;
    expect(stablePrefixShare(first, second)).toBe(1);
  });

  it("deletes the record on account deletion (eraseForAccount)", async () => {
    spyLogs();
    const t = setup();
    t.seedMessages(180, 3_000);
    t.setScript([{ text: "OK" }]);
    await t.sendChat("Hello");
    expect(
      t.db
        .select()
        .from(schema.settings)
        .where(eq(schema.settings.key, `compaction:${DEFAULT_THREAD_ID}`))
        .get(),
    ).toBeDefined();

    await t.bot.eraseForAccount();
    expect(
      t.storage.sql.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='settings'").toArray(),
    ).toHaveLength(0);
  });

  it("stays fast on a chat with 2,500 messages without exceeding DO query parameter limits", async () => {
    spyLogs();
    const t = setup();
    // 2,500 messages (~500 chars each = ~312,500 tokens, well above 120,000).
    t.seedMessages(2_500, 500);

    const t0 = performance.now();
    t.setScript([{ text: "Compacted reply" }]);
    await t.sendChat("First turn on 2500 messages");
    const firstMs = performance.now() - t0;

    const times: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const start = performance.now();
      t.setScript([{ text: `Fast reply ${i}` }]);
      await t.sendChat(`Follow-up ${i}`);
      times.push(performance.now() - start);
    }
    const avgMs = times.reduce((a, b) => a + b, 0) / times.length;
    // Log timing for PR evidence (no message text).
    process.stdout.write(
      `[bench-2500] firstTurnMs=${firstMs.toFixed(1)} avgFollowUpMs=${avgMs.toFixed(1)} samples=${times.map((x) => x.toFixed(1)).join(",")}\n`,
    );
    expect(avgMs).toBeLessThan(1_000);
    expect(stablePrefixShare(t.seen.at(-2)!, t.seen.at(-1)!)).toBe(1);
  });
});

describe("Per-Model token limits in BotAgent (#503)", () => {
  it("handles User switching Main Model in both directions (large -> small -> large)", async () => {
    spyLogs();
    const t = setup();
    // Seed ~50,000 tokens (50 messages * 4,000 chars): fits 120k, exceeds 25.6k (80% of 32k).
    t.seedMessages(50, 4_000);

    // 1. Large Main Model (922k -> 120k limit): no compaction needed.
    t.setModels([
      {
        adapter: t.makeAdapter(() => [{ text: "Large reply" }]),
        vendor: "openai",
        modelId: "gpt-6-luna",
        maxInput: 922_000,
        slot: "main",
      },
    ]);
    await t.sendChat("Turn on large");
    expect(t.seen.at(-1)!).toHaveLength(51);

    // 2. User switches Main Model to a 32k Model: first request fits <= 25,600 tokens.
    t.setModels([
      {
        adapter: t.makeAdapter(() => [{ text: "Small reply" }]),
        vendor: "workers-ai",
        modelId: "@cf/small-32k",
        maxInput: 32_000,
        slot: "main",
      },
    ]);
    await t.sendChat("Turn on small");
    expect(tokensOf(t.seen.at(-1)!)).toBeLessThanOrEqual(25_600);
    expect(t.seen.at(-1)!.at(-1)).toMatchObject({ role: "user", content: "Turn on small" });

    // 3. User switches back to large Main Model and chat grows past 32k: must NOT keep the 25.6k limit!
    const largeLogs = spyLogs();
    const now = Date.now();
    for (let i = 0; i < 16; i += 1) {
      const seq = 100 + i;
      t.db
        .insert(schema.messages)
        .values({
          id: `grown_${seq}`,
          threadId: DEFAULT_THREAD_ID,
          role: i % 2 === 0 ? "user" : "assistant",
          parts: [{ type: "text", content: `Grown ${seq} ${"w".repeat(4_000)}` }],
          kind: "normal",
          runId: i % 2 === 0 ? null : `grown_run_${seq}`,
          seq,
          createdAt: now + seq,
          delivery: "sent",
        })
        .run();
    }
    t.setModels([
      {
        adapter: t.makeAdapter(() => [{ text: "Back on large" }]),
        vendor: "openai",
        modelId: "gpt-6-luna",
        maxInput: 922_000,
        slot: "main",
      },
    ]);
    await t.sendChat("Back on large follow-up");
    expect(tokensOf(t.seen.at(-1)!)).toBeGreaterThan(25_600);
    expect(tokensOf(t.seen.at(-1)!)).toBeLessThanOrEqual(MAX_HISTORY_TOKENS);
    expect(largeLogs.event("turn.compacted")).toEqual([]);
  });

  it("uses the smaller Backup Model limit on failover without overwriting the Main Model record", async () => {
    spyLogs();
    const t = setup();
    t.seedMessages(180, 3_000);

    // Establish Main Model compaction record.
    t.setModels([
      {
        adapter: t.makeAdapter(() => [{ text: "Main ok" }]),
        vendor: "openai",
        modelId: "gpt-6-luna",
        maxInput: 922_000,
        slot: "main",
      },
    ]);
    await t.sendChat("Initial turn");
    const key = `compaction:${DEFAULT_THREAD_ID}`;
    const mainRecord = structuredClone(
      t.db.select().from(schema.settings).where(eq(schema.settings.key, key)).get()?.value,
    );
    expect(mainRecord).toBeDefined();

    // Main fails with 503 -> Backup Model (32k) takes over on the same turn.
    t.setModels([
      {
        adapter: t.makeAdapter(() => [{ error: "503 Service Unavailable" }]),
        vendor: "openai",
        modelId: "gpt-6-luna",
        maxInput: 922_000,
        slot: "main",
      },
      {
        adapter: t.makeAdapter(() => [{ text: "Backup handled it" }]),
        vendor: "workers-ai",
        modelId: "@cf/small-32k",
        maxInput: 32_000,
        slot: "backup",
      },
    ]);
    await t.sendChat("Turn during outage");
    const backupRequest = t.seen.at(-1)!;
    expect(tokensOf(backupRequest)).toBeLessThanOrEqual(25_600);
    expect(backupRequest.at(-1)).toMatchObject({ role: "user", content: "Turn during outage" });

    // Saved Main Model record stayed intact.
    const savedAfter = t.db.select().from(schema.settings).where(eq(schema.settings.key, key)).get()?.value;
    expect(savedAfter).toEqual(mainRecord);
  });

  it("lets search_chat_messages find messages evicted for a 32,000-token Model", async () => {
    spyLogs();
    const t = setup();
    // Seed 45 messages (~45,000 tokens); put a unique keyword in message 1 (evicted for 32k Model).
    t.seedMessages(45, 4_000);
    t.db
      .update(schema.messages)
      .set({ parts: [{ type: "text", content: "Msg 1 alpha-cobalt-7731 " + "z".repeat(4_000) }] })
      .where(eq(schema.messages.id, `seed_${DEFAULT_THREAD_ID}_1`))
      .run();

    const script: ScriptedResponse[] = [
      { toolCalls: [{ id: "tc_search_1", name: "search_chat_messages", input: { query: "alpha-cobalt-7731" } }] },
      { text: "Found it in earlier chat." },
    ];
    t.setModels([
      {
        adapter: t.makeAdapter(() => script),
        vendor: "workers-ai",
        modelId: "@cf/small-32k",
        maxInput: 32_000,
        slot: "main",
      },
    ]);
    await t.sendChat("Do you remember alpha-cobalt-7731?");
    const secondCall = t.seen.at(-1)!;
    const toolResult = secondCall.find((m) => m.role === "tool" && m.toolCallId === "tc_search_1");
    expect(toolResult).toBeDefined();
    expect(String(toolResult!.content)).toContain("alpha-cobalt-7731");
  });
});
