import * as schema from "@duckbot/db/bot-agent";
import {
  botAgentName,
  DEFAULT_THREAD_ID,
  type MessagePart,
  type PutDeskItemInput,
  type UpdatePolicyInput,
} from "@duckbot/domain";
import { EventType, type ModelMessage, type StreamChunk, type TextOptions } from "@tanstack/ai";
import { fakeText } from "@tanstack/ai/testing";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/durable-sqlite";
import { describe, expect, it, vi } from "vite-plus/test";
import type { HarnessEnv } from "../env";
import { fakeDoStorage } from "../testing/do-sqlite";
import type { TurnModel } from "../turn/run-turn";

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
  },
}));

const { BotAgent } = await import("./bot-agent");

function fake<T extends object>(methods: T): T {
  return new Proxy(methods, {
    get: (target, key) => (key === "then" ? undefined : (Reflect.get(target, key) ?? (async () => undefined))),
  });
}

/** Verify no orphan tool calls, no orphan tool results, and no empty assistant messages. */
function assertValidModelMessages(messages: ReadonlyArray<ModelMessage>): void {
  const seenCalls = new Set<string>();
  const seenResults = new Set<string>();
  for (const m of messages) {
    if (m.role === "assistant") {
      const hasCalls = (m.toolCalls?.length ?? 0) > 0;
      const text = typeof m.content === "string" ? m.content : "";
      if (!hasCalls) {
        expect(text.trim().length, `Empty assistant message found: ${JSON.stringify(m)}`).toBeGreaterThan(0);
      }
      for (const call of m.toolCalls ?? []) {
        seenCalls.add(call.id);
      }
    } else if (m.role === "tool") {
      expect(m.toolCallId, "Tool message missing toolCallId").toBeTruthy();
      expect(seenCalls.has(m.toolCallId!), `Tool result without tool call: ${m.toolCallId}`).toBe(true);
      seenResults.add(m.toolCallId!);
    }
  }
  for (const id of seenCalls) {
    expect(seenResults.has(id), `Tool call without tool result: ${id}`).toBe(true);
  }
}

type ScriptedResponse =
  | { text: string }
  | { toolCalls: Array<{ id?: string; name: string; input: unknown }> }
  | { error: string; code?: string };

function setup() {
  const storage = fakeDoStorage();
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
    createSecretRequest: async (input: { name: string }) => ({
      id: `sreq_${input.name.toLowerCase().replace(/[^a-z0-9]/g, "")}`,
      name: input.name,
      status: "pending",
    }),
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
    DB: {
      prepare: () => statement,
      batch: async () => [],
    },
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

  function makeScriptedAdapter(responses: () => ScriptedResponse[]) {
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
      return [{ adapter: makeScriptedAdapter(() => queue), vendor: "openai", modelId: "fake-main", slot: "main" }];
    }
  }

  const bot = new TestBot({ storage, getWebSocketAutoResponseTimestamp: () => null } as never, env);
  Object.assign(bot, { name: botAgentName("user_1", "bot_1") });
  bot.onStart();
  const db = drizzle(storage as unknown as DurableObjectStorage, { schema });

  const waitForTurn = async (runId: string, timeoutMs = 4000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const t = db.select().from(schema.turns).where(eq(schema.turns.runId, runId)).get();
      if (t && t.status !== "working") return t;
      await new Promise((r) => setTimeout(r, 15));
    }
    throw new Error(`Timed out waiting for turn ${runId}`);
  };

  const waitIdle = async (timeoutMs = 4000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const working = db.select().from(schema.turns).where(eq(schema.turns.status, "working")).all();
      if (working.length === 0) return;
      await new Promise((r) => setTimeout(r, 15));
    }
    throw new Error("Timed out waiting for BotAgent to become idle");
  };

  const sendChat = async (text: string, runId = `run_chat_${crypto.randomUUID()}`) => {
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

  const setScript = (responses: ScriptedResponse[]) => {
    queue = [...responses];
  };

  const setModels = (models: TurnModel[] | null) => {
    modelsOverride = models;
  };

  const setPolicy = (policy: UpdatePolicyInput) => bot.updatePolicy(policy);

  return {
    bot,
    db,
    seen,
    desk,
    sendChat,
    waitForTurn,
    waitIdle,
    setScript,
    setModels,
    setPolicy,
    makeScriptedAdapter,
  };
}

describe("Heartbeat tool results in later Model requests (#501)", () => {
  it("sends only the Heartbeat report text in later chat requests, while keeping saved messages and Worked Trace", async () => {
    const t = setup();
    t.setScript([
      { toolCalls: [{ id: "call_hb_1", name: "get_current_model", input: {} }] },
      { text: "Heartbeat report: two tasks need your review." },
      { text: "Sure, here are more details." },
    ]);

    const hb = await t.bot.startBackgroundRun({ origin: "heartbeat", runId: "run_hb_1", prompt: "Heartbeat check" });
    expect(hb.status).toBe("started");
    await t.waitForTurn("run_hb_1");

    await t.sendChat("Tell me more about those tasks");

    const chatRequest = t.seen.at(-1)!;
    assertValidModelMessages(chatRequest);
    expect(chatRequest.some((m) => m.role === "tool")).toBe(false);
    expect(chatRequest.some((m) => m.role === "assistant" && (m.toolCalls?.length ?? 0) > 0)).toBe(false);
    expect(chatRequest).toContainEqual({
      role: "assistant",
      content: "Heartbeat report: two tasks need your review.",
    });

    // Saved chat message and Worked Trace stay unchanged.
    const saved = await t.bot.listMessages(DEFAULT_THREAD_ID);
    const hbMsg = saved.find((m) => m.runId === "run_hb_1");
    expect(hbMsg).toBeDefined();
    expect(hbMsg!.parts.some((p) => p.type === "tool-call" && p.id === "call_hb_1")).toBe(true);
    expect(hbMsg!.parts.some((p) => p.type === "tool-result" && p.toolCallId === "call_hb_1")).toBe(true);
    expect(hbMsg!.parts.some((p) => p.type === "text" && p.content.includes("two tasks need your review"))).toBe(true);

    const turns = await t.bot.listRunTurns("run_hb_1");
    expect(turns[0]?.steps.some((s) => s.toolCallId === "call_hb_1")).toBe(true);
  });

  it("omits tool calls and tool results for a Heartbeat report saved before this change", async () => {
    const t = setup();
    const now = Date.now();
    // Pre-existing Heartbeat saved in SQLite (with turns row and runs row).
    t.db
      .insert(schema.runs)
      .values({
        id: "run_legacy_hb",
        origin: "heartbeat",
        status: "done",
        execution: "cloud",
        localDay: "2026-12-01",
        failedSteps: 0,
        startedAt: now - 10_000,
        endedAt: now - 9_000,
      })
      .run();
    t.db
      .insert(schema.turns)
      .values({
        runId: "run_legacy_hb",
        threadId: DEFAULT_THREAD_ID,
        origin: "heartbeat",
        status: "done",
        step: null,
        failedSteps: 0,
        assistantMessageId: "msg_legacy_hb",
        parentRunId: null,
        originConnectionId: null,
        startedAt: now - 10_000,
        endedAt: now - 9_000,
      })
      .run();
    const legacyParts: MessagePart[] = [
      { type: "tool-call", id: "call_legacy_1", name: "list_tasks", arguments: "{}", state: "complete" },
      {
        type: "tool-result",
        toolCallId: "call_legacy_1",
        content: '{"tasks":["huge payload"]}',
        state: "complete",
        outcome: "ok",
      },
      { type: "text", content: "Legacy Heartbeat report." },
    ];
    t.db
      .insert(schema.messages)
      .values({
        id: "msg_legacy_hb",
        threadId: DEFAULT_THREAD_ID,
        role: "assistant",
        parts: legacyParts,
        runId: "run_legacy_hb",
        seq: 1,
        createdAt: now - 9_000,
        delivery: "sent",
      })
      .run();

    t.setScript([{ text: "Got it." }]);
    await t.sendChat("Thanks");

    const chatRequest = t.seen.at(-1)!;
    assertValidModelMessages(chatRequest);
    expect(chatRequest.some((m) => m.role === "tool")).toBe(false);
    expect(chatRequest.some((m) => m.role === "assistant" && (m.toolCalls?.length ?? 0) > 0)).toBe(false);
    expect(chatRequest).toContainEqual({ role: "assistant", content: "Legacy Heartbeat report." });
  });

  it("keeps tool calls while a Heartbeat waits for an Approval, continues after approval, and strips them once ended", async () => {
    const t = setup();
    await t.setPolicy({ preset: "ask-everything" });
    t.setScript([
      // Heartbeat calls a write tool that requires Approval.
      { toolCalls: [{ id: "call_hb_apr", name: "create_task", input: { title: "Follow up" } }] },
      // After approval, Heartbeat reports its result.
      { text: "Created the Follow up task." },
      // Later chat reply.
      { text: "All set." },
    ]);

    await t.bot.startBackgroundRun({ origin: "heartbeat", runId: "run_hb_apr", prompt: "Heartbeat check" });
    const waitingTurn = await t.waitForTurn("run_hb_apr");
    expect(waitingTurn.status).toBe("waiting");

    const pending = await t.bot.listApprovals("pending");
    expect(pending).toHaveLength(1);

    await t.bot.resolveApproval(pending[0]!.id, true);
    await t.waitIdle();

    // The continuation request received the tool call and its resolved tool result.
    const continuationRequest = t.seen.at(-1)!;
    assertValidModelMessages(continuationRequest);
    expect(
      continuationRequest.some((m) => m.role === "assistant" && m.toolCalls?.some((c) => c.id === "call_hb_apr")),
    ).toBe(true);
    expect(continuationRequest.some((m) => m.role === "tool" && m.toolCallId === "call_hb_apr")).toBe(true);

    // Later chat request omits both turn 1 and turn 2 tool calls/results.
    await t.sendChat("What did you create?");
    const laterChatRequest = t.seen.at(-1)!;
    assertValidModelMessages(laterChatRequest);
    expect(laterChatRequest.some((m) => m.role === "tool")).toBe(false);
    expect(laterChatRequest.some((m) => m.role === "assistant" && (m.toolCalls?.length ?? 0) > 0)).toBe(false);
    expect(laterChatRequest).toContainEqual({ role: "assistant", content: "Created the Follow up task." });
  });

  it("keeps tool calls while a Heartbeat waits for a Secret, and strips them after the Secret is answered", async () => {
    const t = setup();
    t.setScript([
      {
        toolCalls: [
          {
            id: "call_hb_sec",
            name: "request_secret",
            input: {
              name: "ACME_TOKEN",
              purpose: "Check Acme account",
              host: "api.acme.test",
              header: "Authorization",
            },
          },
        ],
      },
      { text: "Please add ACME_TOKEN so I can check Acme." },
      // Chat while secret is still pending.
      { text: "Still waiting for ACME_TOKEN." },
      // Chat after secret is saved.
      { text: "Thanks, I will use ACME_TOKEN now." },
    ]);

    await t.bot.startBackgroundRun({ origin: "heartbeat", runId: "run_hb_sec", prompt: "Heartbeat check" });
    await t.waitForTurn("run_hb_sec");

    // While the Secret card is unanswered, Heartbeat keeps its tool calls.
    await t.sendChat("Did you ask for a key?");
    const whileWaitingRequest = t.seen.at(-1)!;
    assertValidModelMessages(whileWaitingRequest);
    expect(
      whileWaitingRequest.some((m) => m.role === "assistant" && m.toolCalls?.some((c) => c.id === "call_hb_sec")),
    ).toBe(true);
    expect(whileWaitingRequest.some((m) => m.role === "tool" && m.toolCallId === "call_hb_sec")).toBe(true);

    // Answer the Secret card.
    const saved = await t.bot.listMessages(DEFAULT_THREAD_ID);
    const hbMsg = saved.find((m) => m.runId === "run_hb_sec")!;
    const reqPart = hbMsg.parts.find((p) => p.type === "secret-request") as Extract<
      MessagePart,
      { type: "secret-request" }
    >;
    expect(reqPart).toBeDefined();
    await t.bot.secretRequestAnswered({ requestId: reqPart.requestId, name: "ACME_TOKEN", status: "saved" });

    // After the Secret card is answered, later chat requests omit the Heartbeat's tool call/result.
    await t.sendChat("I saved it.");
    const afterAnswerRequest = t.seen.at(-1)!;
    assertValidModelMessages(afterAnswerRequest);
    expect(afterAnswerRequest.some((m) => m.role === "tool" && m.toolCallId === "call_hb_sec")).toBe(false);
    expect(
      afterAnswerRequest.some((m) => m.role === "assistant" && m.toolCalls?.some((c) => c.id === "call_hb_sec")),
    ).toBe(false);
    expect(afterAnswerRequest).toContainEqual({
      role: "assistant",
      content: "Please add ACME_TOKEN so I can check Acme.",
    });
  });

  it("handles parallel tool calls, a failed tool, a denied Approval, a stopped Heartbeat, and a report without text", async () => {
    const t = setup();
    // 1. Parallel tool calls (one ok, one failed) in a Heartbeat.
    t.setScript([
      {
        toolCalls: [
          { id: "call_par_1", name: "get_current_model", input: {} },
          { id: "call_par_2", name: "update_task", input: { id: "missing_task", status: "done" } },
        ],
      },
      { text: "Checked model and task." },
    ]);
    await t.bot.startBackgroundRun({ origin: "heartbeat", runId: "run_hb_par", prompt: "Heartbeat parallel" });
    await t.waitForTurn("run_hb_par");

    // 2. Denied Approval in a Heartbeat.
    await t.setPolicy({ preset: "ask-everything" });
    t.setScript([
      { toolCalls: [{ id: "call_deny_1", name: "create_task", input: { title: "Denied task" } }] },
      { text: "Okay, I skipped creating that task." },
    ]);
    await t.bot.startBackgroundRun({ origin: "heartbeat", runId: "run_hb_deny", prompt: "Heartbeat deny" });
    await t.waitForTurn("run_hb_deny");
    const pendingDeny = await t.bot.listApprovals("pending");
    await t.bot.resolveApproval(pendingDeny[0]!.id, false);
    await t.waitIdle();

    // 3. Stopped Heartbeat (waiting on Approval, then stopped).
    t.setScript([{ toolCalls: [{ id: "call_stop_1", name: "create_task", input: { title: "Stopped task" } }] }]);
    await t.bot.startBackgroundRun({ origin: "heartbeat", runId: "run_hb_stop", prompt: "Heartbeat stop" });
    await t.waitForTurn("run_hb_stop");
    await t.bot.stopRun("run_hb_stop");

    // 4. Heartbeat report without text (whitespace-only text + tool call/result).
    const now = Date.now();
    t.db
      .insert(schema.turns)
      .values({
        runId: "run_hb_notext",
        threadId: DEFAULT_THREAD_ID,
        origin: "heartbeat",
        status: "done",
        step: null,
        failedSteps: 0,
        assistantMessageId: "msg_hb_notext",
        parentRunId: null,
        originConnectionId: null,
        startedAt: now,
        endedAt: now,
      })
      .run();
    t.db
      .insert(schema.messages)
      .values({
        id: "msg_hb_notext",
        threadId: DEFAULT_THREAD_ID,
        role: "assistant",
        parts: [
          { type: "tool-call", id: "call_notext_1", name: "get_current_model", arguments: "{}", state: "complete" },
          {
            type: "tool-result",
            toolCallId: "call_notext_1",
            content: '{"model":"fake"}',
            state: "complete",
            outcome: "ok",
          },
          { type: "text", content: "   \n  " },
        ],
        runId: "run_hb_notext",
        seq: 999,
        createdAt: now,
        delivery: "sent",
      })
      .run();

    // Now send a normal chat turn and inspect the Model request.
    await t.setPolicy({ preset: "act-freely" });
    t.setScript([{ text: "All clear." }]);
    await t.sendChat("Status?");

    const chatRequest = t.seen.at(-1)!;
    assertValidModelMessages(chatRequest);
    expect(chatRequest.some((m) => m.role === "tool")).toBe(false);
    expect(chatRequest.some((m) => m.role === "assistant" && (m.toolCalls?.length ?? 0) > 0)).toBe(false);
    expect(chatRequest).toContainEqual({ role: "assistant", content: "Checked model and task." });
    expect(chatRequest).toContainEqual({ role: "assistant", content: "Okay, I skipped creating that task." });
  });

  it("answers in a chat with more than 100 earlier reports", async () => {
    const t = setup();
    for (let i = 0; i < 120; i += 1) {
      const runId = `run_hb_many_${i}`;
      t.db
        .insert(schema.turns)
        .values({
          runId,
          threadId: DEFAULT_THREAD_ID,
          origin: "heartbeat",
          status: "done",
          failedSteps: 0,
          assistantMessageId: `msg_${runId}`,
          startedAt: i,
          endedAt: i,
        })
        .run();
      t.db
        .insert(schema.messages)
        .values({
          id: `msg_${runId}`,
          threadId: DEFAULT_THREAD_ID,
          role: "assistant",
          parts: [
            { type: "tool-call", id: `call_${i}`, name: "list_tasks", arguments: "{}", state: "complete" },
            { type: "tool-result", toolCallId: `call_${i}`, content: "[]", state: "complete", outcome: "ok" },
            { type: "text", content: `Report ${i}` },
          ],
          runId,
          seq: i + 1,
          createdAt: i,
          delivery: "sent",
        })
        .run();
    }
    t.setScript([{ text: "Here is the newest." }]);
    await t.sendChat("What is new?");
    const request = t.seen.at(-1)!;
    assertValidModelMessages(request);
    expect(request.filter((m) => m.role === "assistant")).toHaveLength(120);
    expect(request.some((m) => m.role === "tool")).toBe(false);
  });

  it("keeps tool results for normal chat turns, Routines, and Triggers", async () => {
    const t = setup();
    // Normal chat turn with a tool call.
    t.setScript([
      { toolCalls: [{ id: "call_user_1", name: "get_current_model", input: {} }] },
      { text: "Chat answer." },
    ]);
    await t.sendChat("Which model?");

    // Routine with a tool call.
    t.setScript([
      { toolCalls: [{ id: "call_rtn_1", name: "get_current_model", input: {} }] },
      { text: "Routine report." },
    ]);
    await t.bot.startBackgroundRun({ origin: "routine", runId: "run_rtn_1", prompt: "Routine prompt" });
    await t.waitForTurn("run_rtn_1");

    // Trigger with a tool call.
    t.setScript([
      { toolCalls: [{ id: "call_trg_1", name: "get_current_model", input: {} }] },
      { text: "Trigger report." },
    ]);
    await t.bot.startBackgroundRun({ origin: "trigger", runId: "run_trg_1", prompt: "Trigger prompt" });
    await t.waitForTurn("run_trg_1");

    // Later chat turn must still receive all three tool calls and results.
    t.setScript([{ text: "Still have them." }]);
    await t.sendChat("Check history");

    const chatRequest = t.seen.at(-1)!;
    assertValidModelMessages(chatRequest);
    for (const id of ["call_user_1", "call_rtn_1", "call_trg_1"]) {
      expect(chatRequest.some((m) => m.role === "tool" && m.toolCallId === id)).toBe(true);
    }
  });

  it("also strips old Heartbeat tool results on Backup Model failover and on compaction retry", async () => {
    const t = setup();
    // 1. Run a Heartbeat with a tool call.
    t.setScript([
      { toolCalls: [{ id: "call_hb_failover", name: "get_current_model", input: {} }] },
      { text: "Heartbeat failover report." },
    ]);
    await t.bot.startBackgroundRun({ origin: "heartbeat", runId: "run_hb_fo", prompt: "Heartbeat check" });
    await t.waitForTurn("run_hb_fo");

    // 2. Primary Model fails with 503 -> Backup Model answers.
    const primaryQueue: ScriptedResponse[] = [{ error: "503 Service Unavailable", code: "503" }];
    const backupQueue: ScriptedResponse[] = [
      // First call refused as too long -> compactHistory retries!
      { error: "maximum context length exceeded", code: "context_length_exceeded" },
      { text: "Backup recovered." },
    ];
    t.setModels([
      {
        adapter: t.makeScriptedAdapter(() => primaryQueue),
        vendor: "openai",
        modelId: "fake-main",
        slot: "main",
      },
      {
        adapter: t.makeScriptedAdapter(() => backupQueue),
        vendor: "anthropic",
        modelId: "fake-backup",
        slot: "backup",
      },
    ]);

    const beforeCount = t.seen.length;
    await t.sendChat("Hello after Heartbeat");
    const newRequests = t.seen.slice(beforeCount);
    // Primary (1) + Backup first attempt (1) + Backup retry after context_length_exceeded (1) = 3 requests.
    expect(newRequests.length).toBeGreaterThanOrEqual(2);
    for (const req of newRequests) {
      assertValidModelMessages(req);
      expect(req.some((m) => m.role === "tool" && m.toolCallId === "call_hb_failover")).toBe(false);
      expect(req.some((m) => m.role === "assistant" && m.toolCalls?.some((c) => c.id === "call_hb_failover"))).toBe(
        false,
      );
      expect(req).toContainEqual({ role: "assistant", content: "Heartbeat failover report." });
    }
  });
});
