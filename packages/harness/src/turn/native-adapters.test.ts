import {
  ChatMessage,
  Effort,
  presetPolicy,
  SlotAssignment,
  slotEffort,
  type MessagePart,
  type ModelRef,
  type ModelStop,
} from "@duckbot/domain";
import type { StreamChunk } from "@tanstack/ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { GATEWAY_401, strictVendors, type VendorAnswer } from "../testing/strict-vendors";
import { devEchoTools } from "../tools/builtin";
import type { HarnessTool } from "../tools/types";
import { GATEWAY_REFUSED, gatewayFetch } from "./ai-gateway";
import { createModelAdapter, resolveModelEndpoint, type RouterConfig } from "./model-router";
import { runTurn, type TurnDeps } from "./run-turn";
import { isModelGone } from "./stopped-model";

const GATEWAY = { AI_GATEWAY_URL: "https://gateway.ai.cloudflare.com/v1/acc/gw" };
const GEMINI = { vendor: "google", model: "gemini-3-flash" } as const;
const GEMINI_25 = { vendor: "google", model: "gemini-2.5-flash" } as const;
const ROUTER = { vendor: "openrouter", model: "anthropic/claude-sonnet-5.5" } as const;
const LUNA = { vendor: "openai", model: "gpt-5-mini" } as const;
const NATIVE = [GEMINI, ROUTER] as const;
/** One Model for each protocol. */
const PROTOCOLS = [
  LUNA,
  { vendor: "openai", model: "gpt-6-luna" },
  { vendor: "anthropic", model: "claude-sonnet-5-5" },
  GEMINI,
  ROUTER,
] as const;

const logs: string[] = [];
beforeEach(() => {
  logs.length = 0;
  for (const level of ["log", "info", "warn", "error", "debug"] as const)
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void logs.push(JSON.stringify(args)));
});
afterEach(() => vi.restoreAllMocks());

const user = (content: string) => ({ role: "user" as const, parts: [{ type: "text" as const, content }] });
/** Storage keeps only the fields of the schema, and a restart reads them from JSON. */
const stored = (parts: MessagePart[]): MessagePart[] =>
  ChatMessage.shape.parts.parse(JSON.parse(JSON.stringify(parts)));

function turn(
  models: ModelRef[],
  send: typeof fetch,
  {
    effort = "medium",
    speed,
    slot = {},
    config = {},
    parentRunId,
    stop,
    ...deps
  }: Partial<TurnDeps> & {
    effort?: Effort;
    speed?: "fast";
    slot?: Partial<SlotAssignment>;
    config?: RouterConfig;
    parentRunId?: string;
    stop?: ModelStop;
  } = {},
) {
  const chunks: StreamChunk[] = [];
  const usage: unknown[] = [];
  const [first, ...rest] = models.map((model) => ({
    ...createModelAdapter({ model, ...slotEffort(effort), speed, ...slot }, resolveModelEndpoint(config, model), {
      apiKey: "sample-key",
      fetch: gatewayFetch(config, send),
    }),
    vendor: model.vendor,
    modelId: model.model,
    ...(stop ? { stop } : {}),
  }));
  const runId = `run_${crypto.randomUUID()}`;
  const run = runTurn(
    { userId: "u", botId: "b", threadId: "t", runId, botName: "Bot", ...(parentRunId ? { parentRunId } : {}) },
    {
      models: [first!, ...rest],
      history: [user("Hi")],
      systemPrompts: ["Be short."],
      abortController: new AbortController(),
      emit: (chunk) => chunks.push(chunk),
      persistAssistant: () => {},
      recordUsage: (u) => void usage.push(u),
      tools: devEchoTools(),
      policy: presetPolicy("ask-for-changes"),
      ...deps,
    },
  );
  return run.then((result) => ({ result, chunks, usage, runId }));
}
const reply = (parts: MessagePart[]) => parts.flatMap((p) => (p.type === "text" ? [p.content] : [])).join("");

describe("Effort at strict vendors", () => {
  type Fields = Partial<Record<Effort, unknown>>;
  const at = (values: Partial<Record<Effort, string>>, field: (value: string) => unknown): Fields =>
    Object.fromEntries(Object.entries(values).map(([level, value]) => [level, field(value)]));
  const LEVELS = { low: "low", medium: "medium", high: "high", extra: "xhigh", max: "max" };
  /** A Model without `xhigh` gets `high` for a saved `Extra`. */
  const NO_EXTRA = { ...LEVELS, extra: "high" };
  /** The highest value is `xhigh`. `Max` keeps the value from before `Extra`. */
  const NO_MAX = { ...LEVELS, max: "high" };
  const TO_HIGH = { ...NO_EXTRA, max: "high" };
  const thinking = (thinkingConfig: unknown) => ({ generationConfig: { thinkingConfig } });

  it.each<[ModelRef["vendor"], string, Fields]>([
    ["openai", "gpt-5-mini", at(TO_HIGH, (v) => ({ reasoning_effort: v }))],
    ["openai", "gpt-5.2", at(NO_MAX, (v) => ({ reasoning_effort: v }))],
    ["openai", "gpt-5.5", at(NO_MAX, (effort) => ({ reasoning: { effort } }))],
    ["openai", "gpt-6-luna", at(LEVELS, (effort) => ({ reasoning: { effort } }))],
    ["anthropic", "claude-sonnet-5-5", at(LEVELS, (effort) => ({ output_config: { effort } }))],
    ["anthropic", "claude-sonnet-4-6", at(NO_EXTRA, (effort) => ({ output_config: { effort } }))],
    ["google", "gemini-3-flash", at(TO_HIGH, (v) => thinking({ thinkingLevel: v.toUpperCase() }))],
    ["google", "gemini-helium", at(NO_MAX, (v) => thinking({ thinkingLevel: v.toUpperCase() }))],
    [
      "google",
      "gemini-3-pro-preview",
      at({ low: "LOW", medium: "LOW", high: "HIGH", extra: "HIGH", max: "HIGH" }, (v) =>
        thinking({ thinkingLevel: v }),
      ),
    ],
    ...(["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.5-flash-lite"] as const).map(
      (model): [ModelRef["vendor"], string, Fields] => [
        "google",
        model,
        at({ low: "1024", medium: "8192", high: "24576", extra: "24576", max: "24576" }, (v) =>
          thinking({ thinkingBudget: Number(v) }),
        ),
      ],
    ),
    ["openrouter", "anthropic/claude-sonnet-5.5", at(LEVELS, (effort) => ({ reasoning: { effort } }))],
    ["openrouter", "google/gemini-3-flash", at(TO_HIGH, (effort) => ({ reasoning: { effort } }))],
    ["vercel-ai-gateway", "openai/gpt-5-mini", at(TO_HIGH, (v) => ({ reasoning_effort: v }))],
  ])("sends the correct field for %s %s at each level, and no vendor refuses it", async (vendor, model, fields) => {
    const vendors = strictVendors();
    for (const effort of Effort.options)
      for (const config of vendor === "vercel-ai-gateway" ? [{}] : [{}, GATEWAY]) {
        await turn([{ vendor, model }], vendors.fetch, { effort, config });
        const { body } = vendors.calls.at(-1)!;
        expect(body).toMatchObject(fields[effort] as object);
        // One vendor field only: Google refuses a level together with a budget.
        if (vendor === "google") expect(Object.keys(body.generationConfig.thinkingConfig)).toHaveLength(1);
      }
    expect(vendors.refusals()).toEqual([]);
    expect(vendors.calls).toHaveLength(Effort.options.length * (vendor === "vercel-ai-gateway" ? 1 : 2));
  });

  it.each<ModelRef>([
    { vendor: "google", model: "gemini-2.0-flash" },
    { vendor: "google", model: "gemini-99-unknown" },
    { vendor: "openrouter", model: "meta-llama/llama-3.3-70b-instruct" },
  ])("sends no field for $vendor $model, which has no Effort", async (model) => {
    const vendors = strictVendors();
    for (const effort of Effort.options) await turn([model], vendors.fetch, { effort });
    for (const { body, refused } of vendors.calls) {
      expect(refused).toBeNull();
      expect(JSON.stringify(body)).not.toMatch(/reasoning|thinking|effort/i);
    }
  });
});

describe("Speed at strict vendors", () => {
  type Body = Record<string, unknown>;
  const LOCAL = { MODEL_BASE_URL: "http://localhost:4014/v1" };

  /** The body of the one request of a turn. */
  async function body(model: ModelRef, options: { speed?: "fast"; config?: RouterConfig }) {
    const vendors = strictVendors();
    const { result } = await turn([model], vendors.fetch, options);
    expect(vendors.refusals()).toEqual([]);
    expect(result.status).toBe("done");
    expect(vendors.calls).toHaveLength(1);
    return vendors.calls[0]!.body as Body;
  }

  it.each<[ModelRef["vendor"], string, Body]>([
    ["openai", "gpt-6.3-astra", { service_tier: "fast" }],
    ["openai", "gpt-5.2", { service_tier: "fast" }],
    // Fast without Effort.
    ["openai", "gpt-4.1", { service_tier: "fast" }],
    ["anthropic", "claude-opus-5-5", { speed: "fast" }],
    ["anthropic", "claude-fable-5-2", { speed: "fast" }],
    ["openrouter", "openai/gpt-5.5", { service_tier: "fast" }],
    ["openrouter", "anthropic/claude-opus-5.5", { service_tier: "fast" }],
  ])("Fast adds only its field to the request of %s %s", async (vendor, model, field) => {
    for (const config of [{}, GATEWAY]) {
      const standard = await body({ vendor, model }, { config });
      expect(JSON.stringify(standard)).not.toMatch(/service_tier|serviceTier|"speed"/);
      expect(await body({ vendor, model }, { config, speed: "fast" })).toEqual({ ...standard, ...field });
    }
  });

  it.each<[ModelRef["vendor"], string]>([
    ["openai", "gpt-5.4-nano"],
    ["anthropic", "claude-opus-5-6"],
    ["google", "gemini-helium"],
    ["openrouter", "anthropic/claude-opus-5.6"],
    ["openrouter", "meta-llama/llama-3.3-70b-instruct"],
    ["vercel-ai-gateway", "openai/gpt-5.5"],
  ])("a saved Fast does not change the request of %s %s, which has no Fast", async (vendor, model) => {
    expect(await body({ vendor, model }, { speed: "fast" })).toEqual(await body({ vendor, model }, {}));
  });

  it.each(PROTOCOLS)("MODEL_BASE_URL never gets a speed for $vendor $model", async (model) => {
    const bodies: unknown[] = [];
    const send: typeof fetch = async (url, init) => {
      bodies.push(await new Request(url, init).json());
      return new Response("no", { status: 400 });
    };
    const fast = model.vendor === "anthropic" ? { ...model, model: "claude-opus-5-5" } : model;
    await turn([fast], send, { config: LOCAL });
    await turn([fast], send, { config: LOCAL, speed: "fast" });
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toEqual(bodies[0]);
  });

  const tool = expect.objectContaining({ name: "get_current_model" });
  it.each<[string, unknown, RouterConfig, Body]>([
    [
      "OpenAI",
      { model: { vendor: "openai", model: "gpt-5.5" }, effort: "max" },
      {},
      {
        model: "gpt-5.5",
        store: false,
        stream: true,
        instructions: "Be short.",
        input: [expect.objectContaining({ role: "user" })],
        reasoning: { effort: "high", summary: "auto" },
        tools: [tool],
      },
    ],
    [
      "Anthropic",
      { model: { vendor: "anthropic", model: "claude-opus-5-5" }, effort: "high" },
      GATEWAY,
      {
        model: "claude-opus-5-5",
        max_tokens: expect.any(Number),
        stream: true,
        system: expect.anything(),
        messages: [expect.objectContaining({ role: "user" })],
        output_config: { effort: "high" },
        thinking: expect.anything(),
        tools: [tool],
      },
    ],
    [
      "MODEL_BASE_URL",
      { model: { vendor: "openai", model: "gpt-5.5" }, effort: "low" },
      LOCAL,
      {
        model: "gpt-5.5",
        stream: true,
        stream_options: { include_usage: true },
        messages: [expect.objectContaining({ role: "system" }), expect.objectContaining({ role: "user" })],
        reasoning_effort: "low",
        tools: [expect.objectContaining({ type: "function" })],
      },
    ],
  ])("does not change the full request of a slot from before Extra and Fast: %s", async (_, saved, config, full) => {
    const slot = SlotAssignment.parse(saved);
    let sent: unknown;
    const send: typeof fetch = async (url, init) => {
      sent ??= await new Request(url, init).json();
      return new Response("no", { status: 400 });
    };
    const model = slot.model;
    await turn([model], send, { slot, config, tools: [] });
    expect(sent).toEqual(full);
  });

  it.each<ModelRef>([
    { vendor: "anthropic", model: "claude-sonnet-4-6" },
    { vendor: "google", model: "gemini-3-flash" },
    { vendor: "openai", model: "gpt-5.4-nano" },
    { vendor: "openrouter", model: "meta-llama/llama-3.3-70b-instruct" },
  ])("a Backup Model $vendor $model without Extra or Fast gets a valid request", async (backup) => {
    const busy = { status: 529, body: { error: { message: "Overloaded" } } };
    // The adapter of Anthropic sends a failed request three times.
    const vendors = strictVendors([busy, busy, busy, { text: "Backup" }]);
    const main = { vendor: "anthropic", model: "claude-opus-5-5" } as const;
    const { result } = await turn([main, backup], vendors.fetch, { effort: "extra", speed: "fast" });
    expect(result).toMatchObject({ status: "done", usedBackup: true });
    expect(vendors.calls[0]!.body).toMatchObject({ speed: "fast", output_config: { effort: "xhigh" } });
    const last = vendors.calls.at(-1)!;
    expect(last.refused).toBeNull();
    expect(JSON.stringify(last.body)).not.toMatch(/service_tier|"speed"/);
  });
});

describe("Chat with the native adapters", () => {
  it.each(NATIVE)("streams text and thinking, and counts the tokens, at $vendor", async (model) => {
    const vendors = strictVendors([{ text: "Hello from the pond", thinking: "The User says hi." }]);
    const { result, chunks, usage } = await turn([model], vendors.fetch);
    expect(result.status).toBe("done");
    expect(reply(result.parts)).toBe("Hello from the pond");
    expect(result.parts[0]).toEqual({ type: "thinking", content: "The User says hi." });
    expect(chunks.filter((c) => c.type === "TEXT_MESSAGE_CONTENT").length).toBeGreaterThan(1);
    expect(usage).toEqual([{ vendor: model.vendor, inputTokens: 11, outputTokens: 7 }]);
  });

  it.each(NATIVE)("keeps an answer of $vendor that stops at the token limit", async (model) => {
    const vendors = strictVendors([{ text: "Half of an ans", cut: true }]);
    const { result, usage } = await turn([model], vendors.fetch);
    expect(result.status).toBe("done");
    expect(reply(result.parts)).toBe("Half of an ans");
    expect(usage).toHaveLength(1);
  });

  it.each([...NATIVE, GEMINI_25])("runs parallel and sequential tool calls at $vendor $model", async (model) => {
    const call = (q: string) => ({ name: "echo_read", input: { q } });
    const vendors = strictVendors([
      { calls: [call("one"), call("two")] },
      { calls: [call("three")] },
      { text: "All done" },
    ]);
    const { result } = await turn([model], vendors.fetch);
    expect(vendors.refusals()).toEqual([]);
    expect(result.status).toBe("done");
    expect(reply(result.parts)).toBe("All done");
    expect(result.parts.filter((p) => p.type === "tool-result")).toHaveLength(3);
    // Effort is in each request of the turn.
    expect(vendors.calls).toHaveLength(3);
    for (const { body } of vendors.calls) expect(JSON.stringify(body)).toMatch(/thinkingConfig|"reasoning":/);
  });

  it.each([...NATIVE, GEMINI_25])("sends a picture and a PDF to $vendor $model", async (model) => {
    const vendors = strictVendors();
    const file = (id: string, name: string, mime: string) => ({ id, name, mime, size: 3 });
    const { withChatFiles } = await import("@duckbot/domain");
    const text = withChatFiles("Read these", [
      file("11111111-1111-4111-8111-111111111111", "duck.png", "image/png"),
      file("22222222-2222-4222-8222-222222222222", "duck.pdf", "application/pdf"),
    ] as never);
    const { result } = await turn([model], vendors.fetch, {
      history: [user(text)],
      readChatFile: async () => new Uint8Array([1, 2, 3]).buffer,
    });
    expect(result.status).toBe("done");
    const { body } = vendors.calls[0]!;
    if (model.vendor === "google")
      expect(body.contents[0].parts).toEqual(
        expect.arrayContaining([
          { inlineData: { data: "AQID", mimeType: "image/png" } },
          { inlineData: { data: "AQID", mimeType: "application/pdf" } },
        ]),
      );
    else
      expect(body.messages.at(-1).content).toEqual(
        expect.arrayContaining([
          { type: "image_url", image_url: { url: "data:image/png;base64,AQID", detail: "auto" } },
          { type: "file", file: { filename: "file.pdf", file_data: "data:application/pdf;base64,AQID" } },
        ]),
      );
  });

  it.each(NATIVE)("stops the request at $vendor", async (model) => {
    const abortController = new AbortController();
    let signal: AbortSignal | null | undefined;
    const hang: typeof fetch = (_url, init) =>
      new Promise((_, reject) => {
        signal = init?.signal;
        signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        setTimeout(() => abortController.abort(), 5);
      });
    const { result } = await turn([model, LUNA], hang, { abortController });
    expect(result).toMatchObject({ status: "stopped", usedBackup: false });
    expect(signal?.aborted).toBe(true);
  });
});

describe("Approval continuation and saved history", () => {
  const ask = { name: "echo_send", input: { to: "bob@example.org", text: "hello" } };

  /** The first Run stops at an Approval. The answer of the User starts a new Run from storage. */
  async function approve(first: ModelRef, second: ModelRef, before: VendorAnswer[] = [], order = [0, 1]) {
    const executed: unknown[] = [];
    const tools = devEchoTools().map((t): HarnessTool =>
      t.name === "echo_send" ? { ...t, execute: async (input) => (executed.push(input), { sent: true }) } : t,
    );
    const vendors = strictVendors([
      ...before,
      { calls: order.map((i) => [ask, { name: "echo_read", input: {} }][i]!) },
    ]);
    const one = await turn([first], vendors.fetch, { tools });
    expect(one.result.status).toBe("waiting");
    const { interruptId, toolCallId } = one.result.interrupts[0]!;
    const signatures = one.result.parts.flatMap((p) => (p.type === "tool-call" ? [p.signature?.value] : []));
    const sent = vendors.calls.length;
    const two = await turn([second], vendors.fetch, {
      tools,
      parentRunId: one.runId,
      history: [user("Hi"), { role: "assistant", parts: stored(one.result.parts) }],
      consumeApproval: async (id) => id === toolCallId,
      resume: {
        items: [{ interruptId, status: "resolved", payload: { approved: true } }],
        pendingToolCallIds: new Set([toolCallId]),
      },
    });
    expect(vendors.refusals()).toEqual([]);
    expect(executed).toEqual([ask.input]);
    expect(two.result.status).toBe("done");
    expect(reply(two.result.parts)).toBe("Hello there");
    return { signatures, body: vendors.calls[sent]!.body, history: one.result.parts };
  }
  const geminiCalls = (body: Record<string, any>) =>
    (body.contents as Array<{ parts: any[] }>).flatMap((c) => c.parts.filter((p) => p.functionCall));

  it("gives Gemini 3 its own thought signatures back after a restart", async () => {
    const read = { calls: [{ name: "echo_read", input: { q: "first" } }] };
    const { signatures, body } = await approve(GEMINI, GEMINI, [read]);
    expect(signatures).toEqual([expect.any(String), expect.any(String), undefined]);
    // The last call did not run, so the history drops it.
    expect(geminiCalls(body).map((p) => p.thoughtSignature)).toEqual(signatures.slice(0, 2));
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "MEDIUM" });
  });

  it("continues when the call with the signature did not run", async () => {
    const { body } = await approve(GEMINI, GEMINI, [], [1, 0]);
    expect(geminiCalls(body)).toMatchObject([
      { functionCall: { name: "echo_send" }, thoughtSignature: "skip_thought_signature_validator" },
    ]);
  });

  it("continues at OpenRouter and at Gemini 2.5", async () => {
    expect((await approve(ROUTER, ROUTER)).body).toMatchObject({ reasoning: { effort: "medium" } });
    await approve(GEMINI_25, GEMINI_25);
  });

  it.each([
    [LUNA, GEMINI],
    [ROUTER, GEMINI],
    [GEMINI, LUNA],
    [GEMINI, ROUTER],
    [GEMINI, { vendor: "google", model: "gemini-3-pro" } as const],
  ] as const)("continues the work of $vendor $model at a different Model", async (first, second) => {
    const { signatures, body } = await approve(first, second);
    const sent = JSON.stringify(body);
    for (const signature of signatures) if (signature) expect(sent).not.toContain(signature);
    if (second.vendor === "google")
      expect(geminiCalls(body)[0].thoughtSignature).toBe("skip_thought_signature_validator");
    else expect(sent).not.toMatch(/thought|signature|metadata/i);
  });

  it("asks for an Approval with an ID that each vendor takes, when Google gives none", async () => {
    const name = "a_tool_with_a_long_name_that_asks_the_user";
    const tools = devEchoTools().map((t) => (t.name === "echo_send" ? { ...t, name } : t));
    const vendors = strictVendors([
      {
        calls: [
          { ...ask, name },
          { ...ask, name },
        ],
      },
    ]);
    const { result } = await turn([GEMINI_25], vendors.fetch, { tools });
    expect(result.status).toBe("waiting");
    const ids = result.interrupts.map((i) => i.toolCallId);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) expect(id).toMatch(/^[\w-]{1,40}$/);
    expect(result.parts.flatMap((p) => (p.type === "tool-call" ? [p.id] : []))).toEqual(ids);
  });
});

describe("A failed request", () => {
  const html = "<html>private plan of the User</html>";
  const errors: Record<string, VendorAnswer> = {
    "429": { status: 429, body: { error: { code: 429, message: "Slow down" } } },
    "503": { status: 503, body: { error: { code: 503, message: "Try later" } } },
    "a 502 page": { status: 502, body: html },
    "an error in the stream": { streamError: { code: 502, message: "Provider failed" } },
  };
  const pairs = [
    [GEMINI, ROUTER],
    [ROUTER, GEMINI],
    [GEMINI, LUNA],
    [ROUTER, LUNA],
  ] as const;

  it.each(pairs.flatMap(([main, backup]) => Object.keys(errors).map((name) => ({ main, backup, name }))))(
    "goes one time to $main.vendor and then to $backup.vendor after $name",
    async ({ main, backup, name }) => {
      const vendors = strictVendors([errors[name]!, { text: "From the backup" }]);
      const { result } = await turn([main, backup], vendors.fetch);
      expect(vendors.calls).toHaveLength(2);
      expect(result).toMatchObject({ status: "done", usedBackup: true });
      expect(reply(result.parts)).toBe("From the backup");
    },
  );

  it.each(NATIVE)("fails over when $vendor closes the connection before the answer", async (model) => {
    const vendors = strictVendors([{ text: "From the backup" }]);
    const { result } = await turn([model, LUNA], async (url, init) =>
      new URL(url instanceof Request ? url.url : url).host === "api.openai.com"
        ? vendors.fetch(url, init)
        : new Response("", { headers: { "content-type": "text/event-stream" } }),
    );
    expect(result).toMatchObject({ status: "done", usedBackup: true });
  });

  it("counts the tokens of an answer that failed", async () => {
    const body = [
      { usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 4, totalTokenCount: 7 } },
      { candidates: [{ content: { role: "model", parts: [] }, finishReason: "MALFORMED_FUNCTION_CALL" }] },
    ];
    const { result, usage } = await turn(
      [GEMINI],
      async () =>
        new Response(body.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""), {
          headers: { "content-type": "text/event-stream" },
        }),
    );
    expect(result.status).toBe("failed");
    expect(usage).toEqual([{ vendor: "google", inputTokens: 3, outputTokens: 4 }]);
  });

  it.each(NATIVE)("fails over when $vendor is not reachable", async (model) => {
    const vendors = strictVendors([{ text: "From the backup" }]);
    let tries = 0;
    const { result } = await turn([model, LUNA], async (url, init) => {
      if (new URL(url instanceof Request ? url.url : url).host !== "api.openai.com") {
        tries += 1;
        throw new TypeError("fetch failed");
      }
      return vendors.fetch(url, init);
    });
    expect(tries).toBe(1);
    expect(result).toMatchObject({ status: "done", usedBackup: true });
  });

  it.each<ModelRef>([
    { vendor: "openai", model: "gpt-6-luna" },
    { vendor: "openai", model: "gpt-5.2" },
    { vendor: "anthropic", model: "claude-opus-5-5" },
  ])("fails over when $vendor is not reachable, because its SDK hides the cause ($model)", async (model) => {
    const vendors = strictVendors([{ text: "From the backup" }]);
    const { result } = await turn([model, GEMINI], async (url, init) => {
      if (new URL(url instanceof Request ? url.url : url).host !== "generativelanguage.googleapis.com")
        throw new TypeError("fetch failed");
      return vendors.fetch(url, init);
    });
    expect(result).toMatchObject({ status: "done", usedBackup: true });
    expect(reply(result.parts)).toBe("From the backup");
  });

  it.each([
    [
      GEMINI,
      { status: 400, body: { error: { code: 400, message: "API key not valid. Please pass a valid API key." } } },
    ],
    // No status in the text of the answer.
    [GEMINI, { status: 401, body: { error: { message: "Unauthorized" } } }],
    [ROUTER, { status: 401, body: { error: { code: 401, message: "User not found." } } }],
  ] as const)("asks for a new key when $vendor refuses it", async (model, answer) => {
    const vendors = strictVendors([answer]);
    const { result } = await turn([model], vendors.fetch);
    expect(result).toMatchObject({ status: "failed", problem: { code: "model_key", vendor: model.vendor } });
    expect(vendors.calls).toHaveLength(1);
  });

  it.each(NATIVE)("puts no text of $vendor in the log or in the chat", async (model) => {
    const vendors = strictVendors([{ status: 400, body: { error: { code: 400, message: html } } }]);
    const { result, chunks } = await turn([model], vendors.fetch);
    expect(result.status).toBe("failed");
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.join("\n") + JSON.stringify(chunks)).not.toContain("private plan");
  });

  it.each<ModelRef>([...NATIVE, LUNA, { vendor: "anthropic", model: "claude-sonnet-5-5" }])(
    "follows no redirect of $vendor with the key",
    async (model) => {
      const seen: Array<string | undefined> = [];
      const { result } = await turn([model], async (_url, init) => {
        seen.push(init?.redirect);
        return new Response(null, { status: 302, headers: { location: "https://other.example.org/" } });
      });
      expect(result.status).toBe("failed");
      expect(seen).toEqual(["manual"]);
    },
  );
});

describe("AI Gateway gives the same result as the vendor", () => {
  const call = (q: string) => ({ name: "echo_read", input: { q } });
  /** The SDKs of OpenAI and Anthropic send a request two more times after a limit or an error of the server. */
  const failed = (model: ModelRef, answer: VendorAnswer): VendorAnswer[] =>
    Array.from({ length: model.vendor === "openai" || model.vendor === "anthropic" ? 3 : 1 }, () => answer);
  const error = (status: number) => ({ status, body: { error: { code: status, message: "No" } } });
  const cases: Record<string, (model: ModelRef) => VendorAnswer[]> = {
    "tools and a streamed answer": () => [{ calls: [call("one"), call("two")] }, { text: "Hello from the pond" }],
    "an answer at the token limit": () => [{ text: "Half of an ans", cut: true }],
    "a refused key": () => [error(401)],
    "a used limit and the Backup Model": (model) => [...failed(model, error(429)), { text: "From the backup" }],
    "an error page and the Backup Model": (model) => [
      ...failed(model, { status: 502, body: "<html></html>" }),
      { text: "From the backup" },
    ],
    "an error in the stream": () => [
      { streamError: { code: 502, message: "Provider failed" } },
      { text: "From the backup" },
    ],
  };

  async function at(config: RouterConfig, model: ModelRef, answers: VendorAnswer[]) {
    const vendors = strictVendors([...answers]);
    const backup = model.vendor === "openrouter" ? GEMINI : ROUTER;
    const { result, chunks, usage } = await turn([model, backup], vendors.fetch, { config, effort: "high" });
    expect(vendors.refusals()).toEqual([]);
    return {
      gateway: vendors.calls.map((c) => c.url.startsWith(GATEWAY.AI_GATEWAY_URL)),
      reply: reply(result.parts),
      same: {
        status: result.status,
        usedBackup: result.usedBackup,
        problem: result.problem,
        parts: result.parts,
        usage,
        bodies: vendors.calls.map((c) => c.body),
        stream: chunks.map((c) => [c.type, "delta" in c ? c.delta : null]),
      },
    };
  }

  it.each(PROTOCOLS.flatMap((model) => Object.keys(cases).map((name) => ({ model, name }))))(
    "$model.vendor $model.model: $name",
    async ({ model, name }) => {
      const answers = cases[name]!(model);
      const direct = await at({}, model, answers);
      const gateway = await at(GATEWAY, model, answers);
      expect(gateway.same).toEqual(direct.same);
      expect(direct.gateway).not.toContain(true);
      expect(gateway.gateway).not.toContain(false);
      if (name === "tools and a streamed answer") {
        expect(gateway.reply).toBe("Hello from the pond");
        expect(gateway.same.status).toBe("done");
        expect(gateway.same.usage).toEqual(
          Array.from({ length: 2 }, () => ({ vendor: model.vendor, inputTokens: 11, outputTokens: 7 })),
        );
        expect(gateway.same.parts.filter((p) => p.type === "tool-result")).toHaveLength(2);
      }
      if (name === "a refused key")
        expect(gateway.same).toMatchObject({
          status: "failed",
          problem: { code: "model_key", vendor: model.vendor },
        });
      if (name === "an answer at the token limit") {
        // The adapter of Anthropic gives an error for this answer, also without the gateway.
        expect(gateway.same.status).toBe(model.vendor === "anthropic" ? "failed" : "done");
        if (model.vendor !== "anthropic") expect(gateway.reply).toBe("Half of an ans");
      }
      if (name.includes("Backup")) expect(gateway.same).toMatchObject({ status: "done", usedBackup: true });
    },
  );
});

describe("AI Gateway refuses the server", () => {
  const TOKEN = "sample-gateway-token-0265";
  const config = { ...GATEWAY, AI_GATEWAY_TOKEN: TOKEN };

  it.each(PROTOCOLS)("shows a problem of the server for $vendor $model", async (model) => {
    const vendors = strictVendors([], { gatewayToken: "a-newer-token" });
    const { result, chunks } = await turn([model], vendors.fetch, { config });
    expect(result).toMatchObject({ status: "failed", problem: { code: "model_server" } });
    expect(chunks).toContainEqual(expect.objectContaining({ type: "RUN_ERROR", code: "model_server" }));
    // The SDKs do not send the request again.
    expect(vendors.calls).toHaveLength(1);
    expect(logs.join("\n")).toContain("models.gateway_refused");
    expect(logs.join("\n") + JSON.stringify([result, chunks])).not.toContain(TOKEN);
  });

  it("does not read a number of the vendor as a refusal of the gateway", async () => {
    const body = { error: { message: "Incorrect API key provided: 424", code: "invalid_api_key" } };
    const { result } = await turn([LUNA], strictVendors([{ status: 401, body }]).fetch, { config: GATEWAY });
    expect(result.problem).toEqual({ code: "model_key", vendor: "openai" });
  });

  const GONE = { status: 404, body: { error: { code: "model_not_found", message: "The model does not exist" } } };
  it("does not say that the vendor stopped the Model, also after the stop date", async () => {
    const stop = { day: "11 December 2026", stopped: true, soon: true };
    const vendors = strictVendors([], { gatewayToken: "a-newer-token" });
    const { result } = await turn([LUNA], vendors.fetch, { config, stop });
    expect(result.problem).toEqual({ code: "model_server" });
    expect(isModelGone(`424 ${GATEWAY_REFUSED}`, stop)).toBe(false);
    expect(isModelGone(GATEWAY_REFUSED, stop)).toBe(false);
  });

  it("is not the reason when the vendor does not have the Model", async () => {
    const { result } = await turn([LUNA], strictVendors([GONE]).fetch, { config: GATEWAY });
    expect(result.problem).toMatchObject({ code: "model_stopped", model: LUNA.model });
    expect(logs.join("\n")).not.toContain("models.gateway_refused");
  });

  it("keeps the stopped Main Model as the problem when the Backup Model meets the refusal", async () => {
    let sent = 0;
    const { result } = await turn(
      [LUNA, ROUTER],
      async () =>
        (sent += 1) === 1 ? Response.json(GONE.body, { status: 404 }) : Response.json(GATEWAY_401, { status: 401 }),
      { config },
    );
    expect(result).toMatchObject({ status: "failed", problem: { code: "model_stopped", model: LUNA.model } });
  });

  it("uses a Backup Model that has a direct address", async () => {
    const vendors = strictVendors([], { gatewayToken: "a-newer-token" });
    const backup = { vendor: "vercel-ai-gateway", model: "openai/gpt-5-mini" } as const;
    const { result } = await turn([LUNA, backup], vendors.fetch, { config });
    expect(result).toMatchObject({ status: "done", usedBackup: true });
    expect(vendors.calls.map((c) => c.headers.get("cf-aig-authorization"))).toEqual([`Bearer ${TOKEN}`, null]);
  });
});
