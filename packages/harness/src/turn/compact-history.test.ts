import { EventType, type ModelMessage, type StreamChunk, type TextOptions } from "@tanstack/ai";
import { fakeText } from "@tanstack/ai/testing";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { MAX_HISTORY_TOKENS, messageTokens } from "./compact-history";
import { createModelAdapter, resolveModelEndpoint } from "./model-router";
import { runTurn, type TurnDeps } from "./run-turn";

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
    expect(sent!.filter((m) => m.role === "tool" && text(m).startsWith("xxx"))).toHaveLength(25);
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
    expect(bodies[1]!.length).toBeLessThan(20_000 * 4);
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
