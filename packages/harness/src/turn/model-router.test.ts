import { bindingAllows, MODEL_KEY_BINDINGS } from "@duckbot/domain";
import { describe, expect, it } from "vite-plus/test";
import { modelProtocol, gatewayHosts, ModelRoutingError, resolveModelEndpoint } from "./model-router";

const ref = { vendor: "openai", model: "gpt-5-mini" } as const;

describe("resolveModelEndpoint", () => {
  it("normalizes saved IDs and selects Responses for direct Luna requests", () => {
    const luna = { ...ref, model: "GPT 6 Luna" };
    expect(resolveModelEndpoint({}, luna).model).toBe("gpt-6-luna");
    expect(modelProtocol(luna, false)).toBe("responses");
    expect(modelProtocol(ref, false)).toBe("chat-completions");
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
    });
  });
  it("uses the AI Gateway compat endpoint with provider-prefixed model", () => {
    const e = resolveModelEndpoint(
      { AI_GATEWAY_URL: "https://gateway.ai.cloudflare.com/v1/acc/gw" },
      { vendor: "google", model: "gemini-3-flash" },
    );
    expect(e.baseURL).toBe("https://gateway.ai.cloudflare.com/v1/acc/gw/compat");
    expect(e.model).toBe("google-ai-studio/gemini-3-flash");
  });
  it("falls back to the vendor endpoint", () => {
    expect(resolveModelEndpoint({}, ref).host).toBe("api.openai.com");
    expect(() => resolveModelEndpoint({}, { vendor: "openai-compatible", model: "x" })).toThrow(ModelRoutingError);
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
