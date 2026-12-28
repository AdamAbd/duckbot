import { ChatMessage, Effort, presetPolicy, type MessagePart, type ModelRef } from "@duckbot/domain";
import type { StreamChunk } from "@tanstack/ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { strictVendors, type VendorAnswer } from "../testing/strict-vendors";
import { devEchoTools } from "../tools/builtin";
import type { HarnessTool } from "../tools/types";
import { createModelAdapter, resolveModelEndpoint, type RouterConfig } from "./model-router";
import { runTurn, type TurnDeps } from "./run-turn";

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
    config = {},
    parentRunId,
    ...deps
  }: Partial<TurnDeps> & { effort?: Effort; config?: RouterConfig; parentRunId?: string } = {},
) {
  const chunks: StreamChunk[] = [];
  const usage: unknown[] = [];
  const [first, ...rest] = models.map((model) => ({
    ...createModelAdapter({ model, effort }, resolveModelEndpoint(config, model), {
      apiKey: "sample-key",
      fetch: send,
    }),
    vendor: model.vendor,
    modelId: model.model,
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
  const LEVELS = { low: "low", medium: "medium", high: "high", max: "max" };
  const NO_MAX = { ...LEVELS, max: "high" };
  const thinking = (thinkingConfig: unknown) => ({ generationConfig: { thinkingConfig } });

  it.each<[ModelRef["vendor"], string, Fields]>([
    ["openai", "gpt-5-mini", at(NO_MAX, (v) => ({ reasoning_effort: v }))],
    ["openai", "gpt-6-luna", at(LEVELS, (effort) => ({ reasoning: { effort } }))],
    ["anthropic", "claude-sonnet-5-5", at(LEVELS, (effort) => ({ output_config: { effort } }))],
    ["google", "gemini-3-flash", at(NO_MAX, (v) => thinking({ thinkingLevel: v.toUpperCase() }))],
    ["google", "gemini-helium", at(NO_MAX, (v) => thinking({ thinkingLevel: v.toUpperCase() }))],
    [
      "google",
      "gemini-3-pro-preview",
      at({ low: "LOW", medium: "LOW", high: "HIGH", max: "HIGH" }, (v) => thinking({ thinkingLevel: v })),
    ],
    ...(["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.5-flash-lite"] as const).map(
      (model): [ModelRef["vendor"], string, Fields] => [
        "google",
        model,
        at({ low: "1024", medium: "8192", high: "24576", max: "24576" }, (v) =>
          thinking({ thinkingBudget: Number(v) }),
        ),
      ],
    ),
    ["openrouter", "anthropic/claude-sonnet-5.5", at(LEVELS, (effort) => ({ reasoning: { effort } }))],
    ["openrouter", "google/gemini-3-flash", at(NO_MAX, (effort) => ({ reasoning: { effort } }))],
    ["vercel-ai-gateway", "openai/gpt-5-mini", at(NO_MAX, (v) => ({ reasoning_effort: v }))],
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
    expect(vendors.calls).toHaveLength(vendor === "vercel-ai-gateway" ? 4 : 8);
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

  it.each([
    [
      GEMINI,
      { status: 400, body: { error: { code: 400, message: "API key not valid. Please pass a valid API key." } } },
    ],
    // AI Gateway has no status in its answer.
    [GEMINI, { status: 401, body: { success: false, error: [{ code: 2009, message: "Unauthorized" }] } }],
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
