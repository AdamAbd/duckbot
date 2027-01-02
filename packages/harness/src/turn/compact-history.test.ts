import { EventType, type ModelMessage, type StreamChunk, type TextOptions } from "@tanstack/ai";
import { fakeText } from "@tanstack/ai/testing";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import {
  MAX_HISTORY_TOKENS,
  MIN_HISTORY_TOKENS,
  MODEL_INPUT_RATIO,
  OVERFLOW_LIMIT_TTL_MS,
  messageTokens,
  modelInputLimit,
  requestOverheadTokens,
} from "./compact-history";
import { createModelAdapter, resolveModelEndpoint } from "./model-router";
import { runTurn, type TurnDeps } from "./run-turn";
import type { HarnessTool } from "../tools/types";

const PRIVATE = "the red house on Elm street";

afterEach(() => vi.restoreAllMocks());

function spyLogs() {
  const lines: string[] = [];
  for (const level of ["info", "warn", "error"] as const)
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void lines.push(String(args[0])));
  return {
    lines,
    event: (name: string) => lines.map((l) => JSON.parse(l)).filter((l) => l.event === name),
  };
}

type History = TurnDeps["history"];
const user = (content: string): History[number] => ({ role: "user", parts: [{ type: "text", content }] });
/** A report with one large tool result, as a Heartbeat saves it. */
const report = (n: number, size = 16_000): History[number] => ({
  role: "assistant",
  parts: [
    { type: "tool-call", id: `call_${n}`, name: "find", arguments: "{}", state: "complete" },
    { type: "tool-result", toolCallId: `call_${n}`, content: "x".repeat(size), state: "complete", outcome: "ok" },
    { type: "text", content: `Report ${n}: ${PRIVATE}` },
  ],
});

async function turn(adapter: TurnDeps["models"][0]["adapter"], history: History, more: Partial<TurnDeps> = {}) {
  const chunks: StreamChunk[] = [];
  const result = await runTurn(
    { userId: "u1", botId: "b1", threadId: "main", runId: "run_1", botName: "Chief of Staff" },
    {
      models: [{ adapter, vendor: "openai", modelId: "gpt-6-luna" }],
      history,
      systemPrompts: ["system"],
      abortController: new AbortController(),
      emit: (c) => chunks.push(c),
      persistAssistant: () => {},
      ...more,
    },
  );
  return { result, chunks };
}

/** Each request that the Model got. */
function recorder(...answers: Array<{ text?: string; error?: string }>) {
  const requests: ModelMessage[][] = [];
  const model = fakeText();
  model.setResponses(
    answers.map((answer) => ({ request }: { request: TextOptions }) => {
      requests.push([...request.messages]);
      return answer;
    }),
  );
  return { model, requests };
}
const text = (m: ModelMessage) => (typeof m.content === "string" ? m.content : "");
const size = (messages: ModelMessage[]) => messages.reduce((n, m) => n + messageTokens(m), 0);

describe("A long chat", () => {
  it("stays below the limit, keeps all chat text, and sends no removed text to a Surface", async () => {
    const logs = spyLogs();
    const { model, requests } = recorder({ text: "Halo!" });
    const history = [...Array.from({ length: 250 }, (_, n) => report(n)), user("Halo")];
    const before = structuredClone(history);
    const { result, chunks } = await turn(model, history);

    expect(result.status).toBe("done");
    const [sent] = requests;
    expect(size(sent!)).toBeLessThan(MAX_HISTORY_TOKENS);
    expect(sent!.filter((m) => text(m).startsWith("Report "))).toHaveLength(250);
    expect(sent!.at(-1)).toMatchObject({ role: "user", content: "Halo" });
    const keptTools = sent!.filter((m) => m.role === "tool" && text(m).startsWith("xxx")).length;
    expect(keptTools).toBeGreaterThan(0);
    expect(keptTools).toBeLessThanOrEqual(25);
    expect(size(sent!)).toBeLessThanOrEqual(Math.ceil(MAX_HISTORY_TOKENS * 0.65));
    expect(history).toEqual(before);
    expect(JSON.stringify(chunks)).not.toContain("compaction:");
    expect(JSON.stringify(chunks)).not.toContain("Elm");
    expect(logs.event("turn.compacted")).toMatchObject([{ reason: "threshold", botId: "b1", runId: "run_1" }]);
    expect(logs.lines.join("")).not.toContain("Elm");
  });

  it("removes the oldest messages when the text alone is too long, but never the instructions of a copied Bot", async () => {
    spyLogs();
    const { model, requests } = recorder({ text: "ok" });
    const history = [...Array.from({ length: 200 }, (_, n) => user(`${n} ${"y".repeat(8_000)}`)), user("newest")];
    await turn(model, history, { sharedBotContext: "maker instructions" });
    const [sent] = requests;
    expect(size(sent!)).toBeLessThan(MAX_HISTORY_TOKENS);
    expect(sent![0]!.content).toBe("maker instructions");
    expect(sent![1]!.content).toMatch(/^\[Duck Bot removed \d+ older messages/);
    expect(sent!.at(-1)!.content).toBe("newest");
  });

  it("changes nothing in a short chat", async () => {
    const logs = spyLogs();
    const { model, requests } = recorder({ text: "ok" });
    await turn(model, [report(1), user("Halo")]);
    expect(requests[0]!.find((m) => m.role === "tool")!.content).toHaveLength(16_000);
    expect(logs.event("turn.compacted")).toEqual([]);
  });

  it("does not count the base64 text of a picture", () => {
    const value = "A".repeat(8_000_000);
    const image = { type: "image" as const, source: { type: "data" as const, mimeType: "image/png", value } };
    expect(messageTokens({ role: "user", content: [image] })).toBeLessThan(10_000);
  });
});

/** The OpenAI adapter with a network that accepts the request, and then reports the failure in the stream. */
function openAi(...answers: Array<{ code: string; message: string } | string>) {
  const bodies: string[] = [];
  const fetch = (async (_url: unknown, init?: RequestInit) => {
    const answer = answers[bodies.push(init?.body as string) - 1]!;
    const response = { id: "resp_1", model: "gpt-6-luna", output: [] };
    const events =
      typeof answer === "string"
        ? [
            { type: "response.created", response },
            { type: "response.output_text.delta", item_id: "m", output_index: 0, content_index: 0, delta: answer },
            { type: "response.completed", response: { ...response, status: "completed" } },
          ]
        : [
            { type: "response.created", response },
            { type: "response.failed", response: { ...response, status: "failed", error: answer } },
          ];
    return new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), {
      headers: { "content-type": "text/event-stream", "x-request-id": "req_0123456789abcdef" },
    });
  }) as typeof globalThis.fetch;
  const model = { vendor: "openai" as const, model: "gpt-6-luna" };
  const { adapter } = createModelAdapter({ model, effort: "medium" }, resolveModelEndpoint({}, model), {
    apiKey: "sk-test",
    fetch,
  });
  return { adapter, bodies };
}
const tooLong = {
  code: "context_length_exceeded",
  message: `Your input exceeds the context window of this model. ${PRIVATE}`,
};

describe("A Model that refuses the request in the stream", () => {
  const history = [...Array.from({ length: 40 }, (_, n) => report(n, 8_000)), user("Halo")];

  it("gets a shorter request one time, and the User sees only the answer", async () => {
    const logs = spyLogs();
    const { adapter, bodies } = openAi(tooLong, "Halo!");
    const { result, chunks } = await turn(adapter, history);
    expect(result.status).toBe("done");
    expect(bodies).toHaveLength(2);
    expect(bodies[1]!.length).toBeLessThan(bodies[0]!.length * 0.6);
    expect(chunks.some((c) => c.type === EventType.RUN_ERROR)).toBe(false);
    expect(logs.event("turn.compacted")).toMatchObject([{ reason: "forced" }]);
  });

  it("logs the code of the provider, and never its message", async () => {
    const logs = spyLogs();
    const { adapter, bodies } = openAi(tooLong, tooLong);
    const { result } = await turn(adapter, history);
    expect(result.status).toBe("failed");
    expect(bodies).toHaveLength(2);
    expect(logs.event("model.call_failed")).toMatchObject([{ vendor: "openai", reason: "context_overflow" }]);
    expect(logs.lines.join("")).not.toContain("Elm");
  });

  it("logs a different failure of the stream, and sends no second request", async () => {
    const logs = spyLogs();
    const { adapter, bodies } = openAi({ code: "invalid_prompt", message: PRIVATE });
    await turn(adapter, history);
    expect(bodies).toHaveLength(1);
    expect(logs.event("model.call_failed")).toMatchObject([{ reason: "invalid_prompt" }]);
  });
});

/** Share of the previous request (in serialized characters) that matches byte-for-byte from index 0. */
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

describe("Stable compaction between requests (#502)", () => {
  it("keeps the prefix byte-for-byte identical between Model calls of one turn with tools", async () => {
    const logs = spyLogs();
    const requests: ModelMessage[][] = [];
    const model = fakeText();
    const replies = [
      { toolCalls: [{ id: "tc_live_1", name: "echo_step", input: { n: 1 } }] },
      { toolCalls: [{ id: "tc_live_2", name: "echo_step", input: { n: 2 } }] },
      { text: "All done." },
    ];
    model.setResponses(
      replies.map((answer) => ({ request }: { request: TextOptions }) => {
        requests.push(structuredClone(request.messages) as ModelMessage[]);
        return answer;
      }),
    );
    const echoTool: HarnessTool = {
      name: "echo_step",
      description: "Echo a step",
      actionClass: "read",
      source: "builtin",
      inputSchema: z.object({ n: z.number() }),
      label: () => "Echo",
      execute: async (input) => ({ ok: true, step: (input as { n: number }).n }),
    };

    // Start above the limit so call 1 compacts to ~60%; calls 2 and 3 must keep the exact same prefix.
    const history: History = [
      ...Array.from({ length: 200 }, (_, n) => ({
        id: `m_${n + 1}`,
        seq: n + 1,
        ...user(`${n} ${"y".repeat(8_000)}`),
      })),
      { id: "m_201", seq: 201, ...user("run tools") },
    ];
    const { result } = await turn(model, history, {
      tools: [echoTool],
      policy: {
        preset: "act-freely",
        levels: { read: "allow", write: "ask", send: "ask", execute: "ask", spend: "ask", destructive: "ask" },
        autoReview: false,
        executeScopes: [],
      },
    });

    expect(result.status).toBe("done");
    expect(requests).toHaveLength(3);
    expect(size(requests[0]!)).toBeLessThanOrEqual(Math.ceil(MAX_HISTORY_TOKENS * 0.65));
    // Every common message from index 0 must be byte-for-byte identical between call 1 -> call 2 -> call 3.
    expect(stablePrefixShare(requests[0]!, requests[1]!)).toBe(1);
    expect(stablePrefixShare(requests[1]!, requests[2]!)).toBe(1);
    // Compaction ran only once (on call 1), not on calls 2 and 3.
    expect(logs.event("turn.compacted")).toHaveLength(1);
  });

  it("keeps a pending Approval tool call and never leaves orphan tool calls or results", async () => {
    spyLogs();
    const requests: ModelMessage[][] = [];
    const model = fakeText();
    model.setResponses([
      ({ request }: { request: TextOptions }) => {
        requests.push(structuredClone(request.messages) as ModelMessage[]);
        return { toolCalls: [{ id: "pending_call_1", name: "send_mail", input: {} }] };
      },
    ]);
    const sendMail: HarnessTool = {
      name: "send_mail",
      description: "Send mail",
      actionClass: "send",
      source: "builtin",
      inputSchema: z.object({}),
      label: () => "Send mail",
      execute: async () => ({ sent: true }),
    };
    const history: History = [
      ...Array.from({ length: 180 }, (_, n) => ({
        id: `m_${n + 1}`,
        seq: n + 1,
        ...user(`${n} ${"y".repeat(8_000)}`),
      })),
      { id: "m_181", seq: 181, ...user("Send the mail") },
    ];
    const r1 = await turn(model, history, {
      tools: [sendMail],
      policy: {
        preset: "ask-everything",
        levels: { read: "ask", write: "ask", send: "ask", execute: "ask", spend: "ask", destructive: "ask" },
        autoReview: false,
        executeScopes: [],
      },
    });
    expect(r1.result.status).toBe("waiting");
    expect(r1.result.interrupts).toHaveLength(1);

    // Now resume with the pending Approval tool call in history (above the limit).
    const resumeHistory: History = [...history, { id: "m_182", seq: 182, role: "assistant", parts: r1.result.parts }];
    const resumeModel = fakeText();
    const resumeRequests: ModelMessage[][] = [];
    resumeModel.setResponses([
      ({ request }: { request: TextOptions }) => {
        resumeRequests.push(structuredClone(request.messages) as ModelMessage[]);
        return { text: "Understood, cancelled." };
      },
    ]);
    const r2 = await runTurn(
      { userId: "u1", botId: "b1", threadId: "main", runId: "run_2", parentRunId: "run_1", botName: "Chief of Staff" },
      {
        models: [{ adapter: resumeModel, vendor: "openai", modelId: "gpt-6-luna" }],
        history: resumeHistory,
        systemPrompts: ["system"],
        abortController: new AbortController(),
        emit: () => undefined,
        persistAssistant: () => undefined,
        tools: [sendMail],
        policy: {
          preset: "ask-everything",
          levels: { read: "ask", write: "ask", send: "ask", execute: "ask", spend: "ask", destructive: "ask" },
          autoReview: false,
          executeScopes: [],
        },
        resume: {
          items: [
            { interruptId: r1.result.interrupts[0]!.interruptId, status: "resolved", payload: { approved: false } },
          ],
          pendingToolCallIds: new Set([r1.result.interrupts[0]!.toolCallId]),
        },
      },
    );
    expect(r2.status, JSON.stringify({ failureCode: r2.failureCode })).toBe("done");
    const sent = resumeRequests[0]!;
    expect(
      sent.some(
        (m) => m.role === "assistant" && m.toolCalls?.some((c) => c.id === r1.result.interrupts[0]!.toolCallId),
      ),
    ).toBe(true);
  });

  it("reuses the shorter cut after an overflow refusal so the next turn fits on the first attempt", async () => {
    spyLogs();
    let saved: NonNullable<TurnDeps["compaction"]>["record"] = null;
    const history: History = [
      ...Array.from({ length: 40 }, (_, n) => ({ id: `r_${n + 1}`, seq: n + 1, ...report(n, 8_000) })),
      { id: "u_41", seq: 41, ...user("First") },
    ];
    const first = openAi(tooLong, "Recovered!");
    const r1 = await turn(first.adapter, history, {
      compaction: {
        record: saved,
        save: (rec) => {
          saved = rec;
        },
      },
    });
    expect(r1.result.status).toBe("done");
    expect(first.bodies).toHaveLength(2);
    expect(saved).not.toBeNull();
    expect(saved!.overflow).toBe(true);

    // Next turn on the same Model reuses the saved reduced limit and succeeds on the first attempt.
    const nextHistory: History = [
      ...history,
      { id: "a_42", seq: 42, role: "assistant", parts: [{ type: "text", content: "Recovered!" }] },
      { id: "u_43", seq: 43, ...user("Second") },
    ];
    const second = openAi("Fits on first try!");
    const r2 = await turn(second.adapter, nextHistory, {
      compaction: {
        record: saved,
        save: (rec) => {
          saved = rec;
        },
      },
    });
    expect(r2.result.status, JSON.stringify({ failureCode: r2.result.failureCode, chunks: r2.chunks })).toBe("done");
    expect(second.bodies).toHaveLength(1);
    expect(second.bodies[0]!.length).toBeLessThan(first.bodies[0]!.length * 0.6);
  });

  it("respects a smaller Backup Model limit on failover without overwriting the Main Model record", async () => {
    spyLogs();
    const history: History = [
      ...Array.from({ length: 180 }, (_, n) => ({
        id: `m_${n + 1}`,
        seq: n + 1,
        ...user(`${n} ${"y".repeat(8_000)}`),
      })),
      { id: "m_181", seq: 181, ...user("Hello") },
    ];
    let saved: NonNullable<TurnDeps["compaction"]>["record"] = null;
    const initial = recorder({ text: "Main reply" });
    await turn(initial.model, history, {
      compaction: {
        record: saved,
        save: (rec) => {
          saved = rec;
        },
      },
    });
    const mainRecord = structuredClone(saved);
    expect(mainRecord).not.toBeNull();

    // Main fails with 503 -> failover to a smaller Backup Model (30,000 token limit).
    const failingMain = recorder({ error: "503 Service Unavailable" });
    const backup = recorder({ text: "Backup reply" });
    const { result } = await turn(failingMain.model, history, {
      models: [
        { adapter: failingMain.model, vendor: "openai", modelId: "gpt-6-luna", slot: "main" },
        { adapter: backup.model, vendor: "anthropic", modelId: "claude-small", slot: "backup" },
      ],
      compaction: {
        record: saved,
        save: (rec) => {
          saved = rec;
        },
        maxTokens: (m) => (m.modelId === "claude-small" ? 30_000 : MAX_HISTORY_TOKENS),
      },
    });
    expect(result.status).toBe("done");
    expect(result.usedBackup).toBe(true);
    expect(size(backup.requests[0]!)).toBeLessThanOrEqual(30_000);
    // Main Model's saved record was NOT overwritten by the Backup Model attempt.
    expect(saved).toEqual(mainRecord);
  });

  it("removes old chat before the tool results of the current turn", async () => {
    spyLogs();
    const { model, requests } = recorder({ text: "ok" });
    const old: History = Array.from({ length: 60 }, (_, n) => ({
      id: `m_${n + 1}`,
      seq: n + 1,
      ...user(`${n} ${"y".repeat(6_000)}`),
    }));
    const work: History = Array.from({ length: 4 }, (_, n) => ({
      id: `w_${n}`,
      seq: 62 + n,
      ...report(n, 40_000),
    }));
    const seen: Array<number | undefined> = [];
    await turn(model, [...old, { id: "q", seq: 61, ...user("Compare these four pages") }, ...work], {
      onVisibleMessages: ({ minSeq }) => void seen.push(minSeq),
    });
    const [sent] = requests;
    expect(size(sent!)).toBeLessThanOrEqual(Math.ceil(MAX_HISTORY_TOKENS * 0.6));
    expect(sent!.filter((m) => m.role === "tool" && text(m).startsWith("xxx"))).toHaveLength(4);
    expect(sent!.some((m) => m.content === "Compare these four pages")).toBe(true);
    // The search of old messages starts exactly where the request starts.
    const first = Number(text(sent![1]!).split(" ")[0]);
    expect(seen.at(-1)).toBe(first + 1);
  });

  it("does not keep the limit of a smaller Model after a change to a larger Model", async () => {
    const logs = spyLogs();
    const { model, requests } = recorder({ text: "ok" });
    const history: History = Array.from({ length: 50 }, (_, n) => ({
      id: `m_${n + 1}`,
      seq: n + 1,
      ...user(`${n} ${"y".repeat(4_000)}`),
    }));
    await turn(model, history, {
      compaction: {
        record: {
          v: 1,
          model: "openai/small",
          maxTokens: 25_000,
          overflow: false,
          firstKeptSeq: 11,
          firstKeptMessageId: "m_11",
          evictedCount: 10,
          clearedThroughSeq: null,
          clearedThroughMessageId: null,
          clearedThroughToolCallId: null,
        },
      },
    });
    expect(requests[0]).toHaveLength(41);
    expect(logs.event("turn.compacted")).toEqual([]);
  });

  it("still works when a single message is larger than the limit", async () => {
    spyLogs();
    const { model, requests } = recorder({ text: "Handled" });
    const huge = user("H".repeat(MAX_HISTORY_TOKENS * 5));
    const { result } = await turn(model, [{ id: "m_1", seq: 1, ...huge }]);
    expect(result.status).toBe("done");
    expect(requests[0]).toHaveLength(1);
    expect(text(requests[0]![0]!)).toHaveLength(MAX_HISTORY_TOKENS * 5);
  });
});

describe("Per-Model token limits (#503)", () => {
  it("computes the complete input limit as min(120,000, floor(80% of maxInput)) and defaults unknown to 120,000", () => {
    expect(modelInputLimit(32_000)).toBe(25_600);
    expect(modelInputLimit(111_616)).toBe(Math.floor(111_616 * MODEL_INPUT_RATIO));
    expect(modelInputLimit(136_000)).toBe(108_800);
    expect(modelInputLimit(272_000)).toBe(MAX_HISTORY_TOKENS);
    expect(modelInputLimit(922_000)).toBe(MAX_HISTORY_TOKENS);
    expect(modelInputLimit(null)).toBe(MAX_HISTORY_TOKENS);
    expect(modelInputLimit(undefined)).toBe(MAX_HISTORY_TOKENS);
  });

  it("fits a long chat into a 32,000-token Model on the first attempt without refusal", async () => {
    const logs = spyLogs();
    const { model, requests } = recorder({ text: "Fits!" });
    // ~45,000 tokens of messages: well below 120,000, but above 80% of 32,000 (25,600).
    const history: History = [
      ...Array.from({ length: 45 }, (_, n) => ({
        id: `m_${n + 1}`,
        seq: n + 1,
        ...user(`${n} ${"a".repeat(4_000)}`),
      })),
      { id: "m_46", seq: 46, ...user("Latest question") },
    ];
    const seen: Array<number | undefined> = [];
    const { result } = await turn(model, history, {
      models: [{ adapter: model, vendor: "workers-ai", modelId: "@cf/small-32k", maxInput: 32_000, slot: "main" }],
      onVisibleMessages: ({ minSeq }) => void seen.push(minSeq),
    });

    expect(result.status).toBe("done");
    expect(requests).toHaveLength(1);
    const [sent] = requests;
    const overhead = requestOverheadTokens(["system"], []);
    expect(size(sent!) + overhead).toBeLessThanOrEqual(25_600);
    expect(sent!.at(-1)).toMatchObject({ role: "user", content: "Latest question" });
    // `search_chat_messages` gets the exact first kept seq of the smaller window.
    const first = Number(text(sent![1]!).split(" ")[0]);
    expect(seen.at(-1)).toBe(first + 1);
    expect(logs.event("turn.compacted")).toHaveLength(1);
    expect(logs.lines.join("")).not.toContain("Latest question");
  });

  it("keeps a 120,000-token limit for a 922,000-token Model", async () => {
    const logs = spyLogs();
    const { model, requests } = recorder({ text: "OK" });
    // ~100,000 tokens: fits inside 120,000 without compacting.
    const underHistory: History = [
      ...Array.from({ length: 50 }, (_, n) => ({
        id: `u_${n + 1}`,
        seq: n + 1,
        ...user(`${n} ${"b".repeat(7_800)}`),
      })),
      { id: "u_51", seq: 51, ...user("Check") },
    ];
    await turn(model, underHistory, {
      models: [{ adapter: model, vendor: "openai", modelId: "gpt-5.4", maxInput: 922_000, slot: "main" }],
    });
    expect(requests[0]).toHaveLength(51);
    expect(logs.event("turn.compacted")).toEqual([]);

    // ~140,000 tokens: compacts to <= 120,000 even though 80% of 922,000 is 737,600.
    const over = recorder({ text: "OK" });
    const overHistory: History = [
      ...Array.from({ length: 70 }, (_, n) => ({
        id: `o_${n + 1}`,
        seq: n + 1,
        ...user(`${n} ${"b".repeat(8_000)}`),
      })),
      { id: "o_71", seq: 71, ...user("Check") },
    ];
    await turn(over.model, overHistory, {
      models: [{ adapter: over.model, vendor: "openai", modelId: "gpt-5.4", maxInput: 922_000, slot: "main" }],
    });
    expect(size(over.requests[0]!)).toBeLessThanOrEqual(MAX_HISTORY_TOKENS);
  });

  it("keeps the 120,000 limit and 20,000 retry for an unknown Model and a custom provider", async () => {
    spyLogs();
    // Custom provider with unknown limit: 60,000 tokens passes without compaction.
    const { model, requests } = recorder({ text: "OK" });
    const mediumHistory: History = [
      ...Array.from({ length: 30 }, (_, n) => ({
        id: `c_${n + 1}`,
        seq: n + 1,
        ...user(`${n} ${"c".repeat(8_000)}`),
      })),
      { id: "c_31", seq: 31, ...user("Custom") },
    ];
    await turn(model, mediumHistory, {
      models: [
        { adapter: model, vendor: "openai-compatible", modelId: "custom_abcdefghijklmnop/local-llm", maxInput: null },
      ],
    });
    expect(requests[0]).toHaveLength(31);

    // Unknown Model refusing at ~80,000 tokens retries below 20,000 tokens so a 32k unknown Model works.
    const history: History = [
      ...Array.from({ length: 40 }, (_, n) => ({ id: `r_${n + 1}`, seq: n + 1, ...report(n, 8_000) })),
      { id: "u_41", seq: 41, ...user("Halo") },
    ];
    const { adapter, bodies } = openAi(tooLong, "Halo!");
    const { result } = await turn(adapter, history, {
      models: [{ adapter, vendor: "openai", modelId: "unknown-small-model", maxInput: null }],
    });
    expect(result.status).toBe("done");
    expect(bodies).toHaveLength(2);
    expect(bodies[1]!.length).toBeLessThan(20_000 * 4);
  });

  it("shrinks proportionally after a refusal on a known Model and lifts the lowered limit after TTL", async () => {
    spyLogs();
    let nowMs = Date.UTC(2027, 0, 2, 10, 0, 0);
    let saved: NonNullable<TurnDeps["compaction"]>["record"] = null;
    // ~90,000 tokens on a known 922k Model (limit 120,000).
    const history: History = [
      ...Array.from({ length: 45 }, (_, n) => ({
        id: `m_${n + 1}`,
        seq: n + 1,
        ...user(`${n} ${"k".repeat(8_000)}`),
      })),
      { id: "m_46", seq: 46, ...user("Ask") },
    ];
    const first = openAi(tooLong, "Recovered");
    const r1 = await turn(first.adapter, history, {
      now: () => nowMs,
      models: [{ adapter: first.adapter, vendor: "openai", modelId: "gpt-6-luna", maxInput: 922_000 }],
      compaction: {
        record: saved,
        save: (rec) => {
          saved = rec;
        },
      },
    });
    expect(r1.result.status).toBe("done");
    expect(first.bodies).toHaveLength(2);
    expect(saved).not.toBeNull();
    expect(saved!.overflow).toBe(true);
    // Proportional (50% of ~90,000 = ~45,000), NOT fixed 20,000!
    expect(saved!.maxTokens).toBeGreaterThan(30_000);
    expect(saved!.maxTokens).toBeLessThan(60_000);
    expect(saved!.overflowUntil).toBe(nowMs + OVERFLOW_LIMIT_TTL_MS);

    // Advance past TTL: the lowered limit ends and the large Model returns to 120,000 without compacting at 60,000.
    nowMs += OVERFLOW_LIMIT_TTL_MS + 1;
    const grownHistory: History = [
      ...history,
      ...Array.from({ length: 20 }, (_, n) => ({
        id: `g_${n + 1}`,
        seq: 47 + n,
        ...user(`extra ${n} ${"m".repeat(8_000)}`),
      })),
    ];
    const afterTtl = recorder({ text: "Full window restored" });
    const r2 = await turn(afterTtl.model, grownHistory, {
      now: () => nowMs,
      models: [{ adapter: afterTtl.model, vendor: "openai", modelId: "gpt-6-luna", maxInput: 922_000 }],
      compaction: {
        record: saved,
        save: (rec) => {
          saved = rec;
        },
      },
    });
    expect(r2.result.status).toBe("done");
    // The request exceeds the old lowered limit (~45k) because the full 120k limit is back!
    expect(size(afterTtl.requests[0]!)).toBeGreaterThan(saved!.maxTokens);
    expect(size(afterTtl.requests[0]!)).toBeLessThanOrEqual(MAX_HISTORY_TOKENS);
  });

  it("subtracts system prompts and tool JSON schemas from the limit and stays safe when overhead fills the window", async () => {
    const logs = spyLogs();
    // 32,000-token Model -> 25,600 total input limit.
    // Long system prompt (~12,000 tokens = 48,000 chars) + 10 tools with large schemas (~4,000 tokens).
    const longSystem = "S".repeat(48_000);
    const bigTools: HarnessTool[] = Array.from({ length: 10 }, (_, i) => ({
      name: `custom_tool_${i}`,
      description: `Tool ${i} ` + "D".repeat(600),
      actionClass: "read",
      source: "builtin",
      inputSchema: z.object({
        query: z.string().describe("Q".repeat(400)),
        filter: z.string().optional().describe("F".repeat(400)),
      }),
      label: () => `Tool ${i}`,
      execute: async () => ({ ok: true }),
    }));
    const { model, requests } = recorder({ text: "Fits with tools" });
    // ~18,000 tokens of messages: would fit in 25,600 alone, but NOT with ~16,000 tokens of overhead!
    const history: History = [
      ...Array.from({ length: 18 }, (_, n) => ({
        id: `t_${n + 1}`,
        seq: n + 1,
        ...user(`${n} ${"x".repeat(4_000)}`),
      })),
      { id: "t_19", seq: 19, ...user("Final ask") },
    ];
    const { result } = await turn(model, history, {
      models: [{ adapter: model, vendor: "workers-ai", modelId: "@cf/small-32k", maxInput: 32_000 }],
      systemPrompts: [longSystem],
      tools: bigTools,
      policy: {
        preset: "act-freely",
        levels: { read: "allow", write: "ask", send: "ask", execute: "ask", spend: "ask", destructive: "ask" },
        autoReview: false,
        executeScopes: [],
      },
    });
    expect(result.status).toBe("done");
    const [sent] = requests;
    const overhead = requestOverheadTokens([longSystem], bigTools);
    expect(overhead).toBeGreaterThan(14_000);
    expect(size(sent!) + overhead).toBeLessThanOrEqual(25_600);
    expect(sent!.at(-1)).toMatchObject({ role: "user", content: "Final ask" });

    // Extreme case: system prompt alone exceeds 25,600 tokens (~30,000 tokens).
    // Must not produce a negative/zero limit, must keep newest User message and tool call pairs,
    // and must not compact repeatedly with no effect on subsequent Model calls in the same turn.
    const extremeLogs = spyLogs();
    const extremeRequests: ModelMessage[][] = [];
    const extremeModel = fakeText();
    const stepTool: HarnessTool = {
      name: "tiny_step",
      description: "Run one step",
      actionClass: "read",
      source: "builtin",
      inputSchema: z.object({ step: z.number() }),
      label: () => "Step",
      execute: async () => ({ ok: true }),
    };
    extremeModel.setResponses([
      ({ request }: { request: TextOptions }) => {
        extremeRequests.push(structuredClone(request.messages) as ModelMessage[]);
        return { toolCalls: [{ id: "tc_ext_1", name: "tiny_step", input: { step: 1 } }] };
      },
      ({ request }: { request: TextOptions }) => {
        extremeRequests.push(structuredClone(request.messages) as ModelMessage[]);
        return { text: "Done despite huge prompt" };
      },
    ]);
    const extremeHistory: History = [
      ...Array.from({ length: 10 }, (_, n) => ({
        id: `e_${n + 1}`,
        seq: n + 1,
        ...user(`old ${n} ${"z".repeat(2_000)}`),
      })),
      { id: "e_11", seq: 11, ...user("Newest user message " + "u".repeat(MIN_HISTORY_TOKENS * 6)) },
    ];
    const extremeResult = await turn(extremeModel, extremeHistory, {
      models: [{ adapter: extremeModel, vendor: "workers-ai", modelId: "@cf/small-32k", maxInput: 32_000 }],
      systemPrompts: ["H".repeat(120_000)],
      tools: [stepTool],
      policy: {
        preset: "act-freely",
        levels: { read: "allow", write: "ask", send: "ask", execute: "ask", spend: "ask", destructive: "ask" },
        autoReview: false,
        executeScopes: [],
      },
    });
    expect(extremeResult.result.status).toBe("done");
    expect(extremeRequests).toHaveLength(2);
    // Call 1 evicted all 10 old messages and kept the newest User message.
    expect(extremeRequests[0]!.some((m) => text(m).startsWith("Newest user message"))).toBe(true);
    // Call 2 kept the newest User message AND the tool call + tool result pair, with no useless repeat compaction!
    expect(extremeRequests[1]!.some((m) => text(m).startsWith("Newest user message"))).toBe(true);
    expect(extremeRequests[1]!.some((m) => m.role === "assistant" && m.toolCalls?.[0]?.id === "tc_ext_1")).toBe(true);
    expect(extremeRequests[1]!.some((m) => m.role === "tool" && m.toolCallId === "tc_ext_1")).toBe(true);
    expect(extremeLogs.event("turn.compacted")).toHaveLength(1);
    void logs;
  });

  it("keeps the prefix stable when system prompt size changes slightly between turns", async () => {
    const logs = spyLogs();
    let saved: NonNullable<TurnDeps["compaction"]>["record"] = null;
    const history: History = [
      ...Array.from({ length: 40 }, (_, n) => ({
        id: `s_${n + 1}`,
        seq: n + 1,
        ...user(`${n} ${"p".repeat(4_000)}`),
      })),
      { id: "s_41", seq: 41, ...user("Turn 1") },
    ];
    const r1 = recorder({ text: "Reply 1" });
    await turn(r1.model, history, {
      models: [{ adapter: r1.model, vendor: "workers-ai", modelId: "@cf/small-32k", maxInput: 32_000 }],
      systemPrompts: ["Base system prompt " + "a".repeat(2_000)],
      compaction: {
        record: saved,
        save: (rec) => {
          saved = rec;
        },
      },
    });
    expect(logs.event("turn.compacted")).toHaveLength(1);

    // Turn 2: system prompt grows by 400 tokens (+1,600 chars). Must NOT compact again; prefix stays identical.
    const nextHistory: History = [
      ...history,
      { id: "s_42", seq: 42, role: "assistant", parts: [{ type: "text", content: "Reply 1" }] },
      { id: "s_43", seq: 43, ...user("Turn 2") },
    ];
    const r2 = recorder({ text: "Reply 2" });
    await turn(r2.model, nextHistory, {
      models: [{ adapter: r2.model, vendor: "workers-ai", modelId: "@cf/small-32k", maxInput: 32_000 }],
      systemPrompts: ["Base system prompt " + "a".repeat(3_600)],
      compaction: {
        record: saved,
        save: (rec) => {
          saved = rec;
        },
      },
    });
    expect(logs.event("turn.compacted")).toHaveLength(1);
    expect(stablePrefixShare(r1.requests[0]!, r2.requests[0]!)).toBe(1);
  });

  it("fits on failover from a large Main Model to a small Backup Model without overwriting Main's record", async () => {
    spyLogs();
    const history: History = [
      ...Array.from({ length: 160 }, (_, n) => ({
        id: `f_${n + 1}`,
        seq: n + 1,
        ...user(`${n} ${"y".repeat(4_000)}`),
      })),
      { id: "f_161", seq: 161, ...user("Failover ask") },
    ];
    let saved: NonNullable<TurnDeps["compaction"]>["record"] = null;
    const first = recorder({ text: "Main ok" });
    await turn(first.model, history, {
      models: [{ adapter: first.model, vendor: "openai", modelId: "gpt-6-luna", maxInput: 922_000, slot: "main" }],
      compaction: {
        record: saved,
        save: (rec) => {
          saved = rec;
        },
      },
    });
    const mainRecord = structuredClone(saved);
    expect(mainRecord).not.toBeNull();

    const failingMain = recorder({ error: "503 Service Unavailable" });
    const smallBackup = recorder({ text: "Backup ok" });
    const { result } = await turn(failingMain.model, history, {
      models: [
        { adapter: failingMain.model, vendor: "openai", modelId: "gpt-6-luna", maxInput: 922_000, slot: "main" },
        {
          adapter: smallBackup.model,
          vendor: "workers-ai",
          modelId: "@cf/small-32k",
          maxInput: 32_000,
          slot: "backup",
        },
      ],
      compaction: {
        record: saved,
        save: (rec) => {
          saved = rec;
        },
      },
    });
    expect(result.status).toBe("done");
    expect(result.usedBackup).toBe(true);
    expect(size(smallBackup.requests[0]!)).toBeLessThanOrEqual(25_600);
    expect(saved).toEqual(mainRecord);
  });
});
