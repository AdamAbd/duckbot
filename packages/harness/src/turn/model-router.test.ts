import {
  bindingAllows,
  MODEL_KEY_BINDINGS,
  slotEffort,
  type Effort,
  type ModelCatalog,
  type ModelRef,
} from "@duckbot/domain";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { runTurn, type TurnDeps } from "./run-turn";
import {
  createModelAdapter,
  modelProtocol,
  gatewayHosts,
  ModelRoutingError,
  resolveAdvancedEndpoint,
  resolveModelEndpoint,
} from "./model-router";

const ref = { vendor: "openai", model: "gpt-5-mini" } as const;

describe("resolveModelEndpoint", () => {
  it("normalizes saved IDs and selects Responses for direct Luna requests", () => {
    const luna = { ...ref, model: "GPT 6 Luna" };
    expect(resolveModelEndpoint({}, luna).model).toBe("gpt-6-luna");
    expect(modelProtocol(luna)).toBe("responses");
    expect(modelProtocol({ ...ref, model: "gpt-5.5" })).toBe("responses");
    expect(modelProtocol(ref)).toBe("chat-completions");
    expect(modelProtocol({ vendor: "anthropic", model: "claude-opus-5-5" })).toBe("anthropic-messages");
    const id = "deepseek-ai/deepseek-v4.1-flash-1017";
    for (const model of [id, "@cf/" + id])
      expect(
        resolveModelEndpoint(
          {},
          { vendor: "workers-ai", model },
          "https://api.cloudflare.com/client/v4/accounts/" + "a".repeat(32) + "/ai/v1",
        ).model,
      ).toBe("@cf/" + id);
  });
  it("uses MODEL_BASE_URL first (emulate)", () => {
    const e = resolveModelEndpoint({ MODEL_BASE_URL: "http://localhost:4014/v1/" }, ref);
    expect(e).toEqual({
      baseURL: "http://localhost:4014/v1",
      model: "gpt-5-mini",
      host: "localhost:4014",
      viaGateway: true,
      local: true,
      protocol: "chat-completions",
      headers: {},
    });
  });
  it.each([
    ["google", "gemini-3-flash", "gemini", "https://generativelanguage.googleapis.com", "google-ai-studio"],
    ["openrouter", "google/gemini-3-flash", "openrouter", "https://openrouter.ai/api/v1", "openrouter"],
  ] as const)("uses the own API of %s, also through AI Gateway", (vendor, model, protocol, base, path) => {
    expect(resolveModelEndpoint({}, { vendor, model })).toMatchObject({ baseURL: base, model, protocol });
    const gateway = { AI_GATEWAY_URL: "https://gateway.ai.cloudflare.com/v1/acc/gw/" };
    expect(resolveModelEndpoint(gateway, { vendor, model })).toMatchObject({
      baseURL: `https://gateway.ai.cloudflare.com/v1/acc/gw/${path}`,
      model,
      protocol,
      headers: { "cf-aig-collect-log-payload": "false" },
    });
  });
  it("sends a Gemini Model to a server with one OpenAI-compatible address as Chat Completions", () => {
    const local = { MODEL_BASE_URL: "http://localhost:4014/v1" };
    expect(resolveModelEndpoint(local, { vendor: "google", model: "gemini-3-flash" })).toMatchObject({
      baseURL: "http://localhost:4014/v1",
      protocol: "chat-completions",
    });
  });
  it("sends a decision to the vendor directly, because AI Gateway does not document its path", () => {
    const jev = { vendor: "openrouter", model: "typesafe/jev-1.16" } as const;
    const at = (config: Parameters<typeof resolveAdvancedEndpoint>[0]) =>
      resolveAdvancedEndpoint(config, "decision", jev);
    expect(at({})).toMatchObject({ baseURL: "https://openrouter.ai/api/v1", model: jev.model, headers: {} });
    expect(at({ AI_GATEWAY_URL: "https://gateway.ai.cloudflare.com/v1/acc/gw" })).toMatchObject({
      baseURL: "https://openrouter.ai/api/v1",
      model: jev.model,
      viaGateway: false,
      headers: {},
    });
    expect(at({ MODEL_BASE_URL: "http://localhost:4014/v1" }).baseURL).toBe("http://localhost:4014/v1");
    expect(() => resolveAdvancedEndpoint({}, "decision", ref)).toThrow(ModelRoutingError);
  });
  it("checks the Workers AI account and the exact Model before a media request", () => {
    const model = { vendor: "workers-ai", model: "deepgram/aura-2-en" } as const;
    const account = "https://api.cloudflare.com/client/v4/accounts/" + "a".repeat(32) + "/ai/v1";
    expect(() => resolveAdvancedEndpoint({}, "speech", model, "https://example.org/ai/v1")).toThrow(ModelRoutingError);
    expect(() => resolveAdvancedEndpoint({}, "speech", { ...model, model: "@cf/deepgram/other" }, account)).toThrow(
      ModelRoutingError,
    );
    expect(resolveAdvancedEndpoint({ MODEL_BASE_URL: "http://localhost:4014/v1" }, "speech", model).baseURL).toBe(
      "http://localhost:4014/run/@cf/deepgram/aura-2-en",
    );
  });
  it("uses the Vercel REST transcription endpoint, including on a local server", () => {
    const ref = { vendor: "vercel-ai-gateway", model: "openai/gpt-transcribe" } as const;
    expect(resolveAdvancedEndpoint({}, "transcription", ref).baseURL).toBe(
      "https://ai-gateway.vercel.sh/v4/ai/transcription-model",
    );
    expect(resolveAdvancedEndpoint({ MODEL_BASE_URL: "http://localhost:4014/v1" }, "transcription", ref).baseURL).toBe(
      "http://localhost:4014/v4/ai/transcription-model",
    );
    expect(() => resolveAdvancedEndpoint({}, "speech", { ...ref, model: "openai/tts-1" })).toThrow(ModelRoutingError);
  });
  it("sends a recording to the path of OpenAI, and to no other vendor", () => {
    const whisper = { vendor: "openai", model: "whisper-1" } as const;
    const at = (config: Parameters<typeof resolveAdvancedEndpoint>[0]) =>
      resolveAdvancedEndpoint(config, "transcription", whisper);
    expect(at({})).toMatchObject({ baseURL: "https://api.openai.com/v1", model: "whisper-1" });
    expect(at({ AI_GATEWAY_URL: "https://gateway.ai.cloudflare.com/v1/acc/gw" })).toMatchObject({
      baseURL: "https://gateway.ai.cloudflare.com/v1/acc/gw/openai",
      model: "whisper-1",
      headers: { "cf-aig-collect-log-payload": "false" },
    });
    const other = { vendor: "openrouter", model: "openai/whisper-1" } as const;
    expect(() => resolveAdvancedEndpoint({}, "transcription", other)).toThrow(ModelRoutingError);
  });
  it("falls back to the vendor endpoint", () => {
    expect(resolveModelEndpoint({}, ref).host).toBe("api.openai.com");
    // Its key must not go to a different vendor behind the gateway.
    for (const config of [{}, { AI_GATEWAY_URL: "https://gateway.ai.cloudflare.com/v1/acc/gw" }])
      expect(() => resolveModelEndpoint(config, { vendor: "openai-compatible", model: "x" })).toThrow(
        ModelRoutingError,
      );
  });
  it("lets a key reach only its vendor host or a configured gateway", () => {
    const b = MODEL_KEY_BINDINGS.openai;
    expect(bindingAllows(b, "https://api.openai.com/v1/chat", [])).toBe(true);
    expect(bindingAllows(b, "https://evil.example/v1", [])).toBe(false);
    expect(
      bindingAllows(b, "http://localhost:4014/v1", gatewayHosts({ MODEL_BASE_URL: "http://localhost:4014/v1" })),
    ).toBe(true);
  });
});

/** The one request that a turn sends for a Model Slot. The fake vendor refuses it. */
async function sentRequest(
  model: ModelRef,
  effort: Effort,
  config: Parameters<typeof resolveModelEndpoint>[0] = {},
  resume?: TurnDeps["resume"],
  catalog?: ModelCatalog,
) {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  const requests: Request[] = [];
  const fake: typeof fetch = async (url, init) => {
    requests.push(new Request(url, init));
    return Response.json({ error: { type: "invalid_request_error", message: "refused" } }, { status: 400 });
  };
  const routed = createModelAdapter({ model, ...slotEffort(effort) }, resolveModelEndpoint(config, model), {
    apiKey: "sk-ant-oat-fake",
    fetch: fake,
    ...(catalog ? { catalog } : {}),
  });
  await runTurn(
    { userId: "u", botId: "b", threadId: "t", runId: "run_effort", botName: "Bot" },
    {
      models: [{ ...routed, vendor: model.vendor }],
      history: [{ role: "user", parts: [{ type: "text", content: "Hi" }] }],
      systemPrompts: ["Be short."],
      abortController: new AbortController(),
      emit: () => {},
      persistAssistant: () => {},
      ...(resume ? { resume } : {}),
    },
  );
  expect(requests.length).toBeGreaterThan(0);
  const request = requests[0]!;
  return { url: request.url, headers: request.headers, body: (await request.json()) as Record<string, unknown> };
}

const GATEWAY = { AI_GATEWAY_URL: "https://gateway.ai.cloudflare.com/v1/acc/gw" };

describe("Effort in the vendor request (EG-11)", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each<[ModelRef["vendor"], string, Effort, string, Record<string, unknown>]>([
    ["openai", "gpt-5-mini", "low", "/chat/completions", { reasoning_effort: "low" }],
    ["openai", "gpt-5.5", "max", "/responses", { store: false, reasoning: { effort: "high" } }],
    ["openai", "gpt-5.5", "extra", "/responses", { reasoning: { effort: "xhigh" } }],
    ["openai", "gpt-6-luna", "max", "/responses", { reasoning: { effort: "max" } }],
    ["openai", "gpt-5-pro", "low", "/chat/completions", { reasoning_effort: "high" }],
    ["openai", "gpt-5.5-pro", "low", "/responses", { reasoning: { effort: "medium" } }],
    [
      "google",
      "gemini-3-pro",
      "medium",
      "/v1beta/models/gemini-3-pro:streamGenerateContent",
      { generationConfig: { thinkingConfig: { thinkingLevel: "MEDIUM" } } },
    ],
    ["openrouter", "anthropic/claude-sonnet-5.5", "low", "/chat/completions", { reasoning: { effort: "low" } }],
    ["openrouter", "anthropic/claude-sonnet-5.5", "max", "/chat/completions", { reasoning: { effort: "max" } }],
    ["vercel-ai-gateway", "openai/gpt-5-mini", "high", "/chat/completions", { reasoning_effort: "high" }],
    ["anthropic", "claude-sonnet-5-5", "max", "/v1/messages", { output_config: { effort: "max" } }],
    ["anthropic", "claude-opus-5-9", "low", "/v1/messages", { output_config: { effort: "low" } }],
    [
      "anthropic",
      "claude-haiku-4-5-20251001",
      "low",
      "/v1/messages",
      { model: "claude-haiku-4-5-20251001", thinking: { type: "enabled" } },
    ],
  ])("%s %s at %s", async (vendor, model, effort, path, fields) => {
    for (const config of vendor === "vercel-ai-gateway" ? [{}] : [{}, GATEWAY]) {
      const sent = await sentRequest({ vendor, model }, effort, config);
      expect(new URL(sent.url).pathname.endsWith(path)).toBe(true);
      expect(sent.body).toMatchObject(fields);
    }
  });

  it.each<[ModelRef["vendor"], string]>([
    ["openai", "gpt-4.1"],
    ["google", "gemini-2.0-flash"],
    ["openrouter", "meta-llama/llama-3.3-70b-instruct"],
    ["anthropic", "claude-opus-4-1"],
  ])("sends no Effort field for %s %s", async (vendor, model) => {
    const { body } = await sentRequest({ vendor, model }, "high");
    for (const key of ["reasoning_effort", "reasoning", "thinking", "output_config", "generationConfig.thinkingConfig"])
      expect(body).not.toHaveProperty(key);
  });

  it("sends the Effort of a Model that only the remote catalog knows", async () => {
    const effort = { low: "low", high: "xhigh" } as const;
    const catalog = { "openai/nova-1": { effort }, "anthropic/nova-1": { effort } };
    const openai = await sentRequest({ vendor: "openai", model: "nova-1" }, "max", {}, undefined, catalog);
    expect(openai.body).toMatchObject({ reasoning_effort: "xhigh" });
    const anthropic = await sentRequest({ vendor: "anthropic", model: "nova-1" }, "max", {}, undefined, catalog);
    expect(anthropic.body).toMatchObject({ output_config: { effort: "xhigh" } });
    expect(new URL(openai.url).host).toBe("api.openai.com");
  });

  it("sends the Effort to the dev Model server too", async () => {
    const sent = await sentRequest({ vendor: "anthropic", model: "claude-sonnet-5-5" }, "low", {
      MODEL_BASE_URL: "http://localhost:4014/v1",
    });
    expect(sent.url).toBe("http://localhost:4014/v1/chat/completions");
    expect(sent.body).toMatchObject({ reasoning_effort: "low" });
  });

  it("sends an Anthropic key only as an API key, never as a login token", async () => {
    const { headers } = await sentRequest({ vendor: "anthropic", model: "claude-sonnet-5-5" }, "low");
    expect(headers.get("x-api-key")).toBe("sk-ant-oat-fake");
    expect(headers.get("authorization")).toBeNull();
  });
});

describe("AI Gateway logs (EG-12)", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each<ModelRef>([
    { vendor: "openai", model: "gpt-5-mini" },
    { vendor: "openai", model: "gpt-5.5" },
    { vendor: "anthropic", model: "claude-sonnet-5-5" },
    { vendor: "google", model: "gemini-3-pro" },
    { vendor: "openrouter", model: "google/gemini-3-pro" },
  ])("turns off prompt storage for $vendor $model", async (model) => {
    const viaGateway = await sentRequest(model, "low", GATEWAY);
    expect(viaGateway.url.startsWith(GATEWAY.AI_GATEWAY_URL)).toBe(true);
    expect(viaGateway.headers.get("cf-aig-collect-log-payload")).toBe("false");
    expect((await sentRequest(model, "low")).headers.has("cf-aig-collect-log-payload")).toBe(false);
  });
});
