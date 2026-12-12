import { it, expect, vi } from "vite-plus/test";
import { discoverModels } from "./vendor-models";
import { resolveModelEndpoint } from "../turn/model-router";

const base = "https://api.cloudflare.com/client/v4/accounts/" + "a".repeat(32) + "/ai/v1";
it("uses the account endpoint and the model name for Workers AI", async () => {
  const key = vi.fn(async () => "fake");
  const ids = await discoverModels("workers-ai", base, key, async (url, init) => {
    expect(url).toContain("/ai/models/search?");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer fake");
    expect(init?.redirect).toBe("manual");
    return Response.json({
      result: [
        { id: "uuid", name: "@cf/example/model", task: { name: "Text Generation" } },
        { name: "other", task: { name: "Translation" } },
      ],
    });
  });
  expect(ids).toEqual(["@cf/example/model"]);
  await expect(discoverModels("workers-ai", base + ".example.com", key)).rejects.toThrow();
  expect(key).toHaveBeenCalledTimes(1);
});
it("uses the public Vercel catalog without sending a key and keeps the full model ID", async () => {
  const key = vi.fn(async () => "fake");
  const ids = await discoverModels("vercel-ai-gateway", null, key, async (url) => {
    expect(url).toBe("https://ai-gateway.vercel.sh/v1/models");
    return Response.json({
      data: [
        { id: "openai/test", type: "language" },
        { id: "other", type: "image" },
      ],
    });
  });
  expect(ids).toEqual(["openai/test"]);
  expect(key).not.toHaveBeenCalled();
  expect(
    resolveModelEndpoint({ AI_GATEWAY_URL: "https://example.org" }, { vendor: "vercel-ai-gateway", model: ids[0]! }),
  ).toMatchObject({ model: "openai/test", host: "ai-gateway.vercel.sh" });
});
it("reports a rejected OpenAI catalog request without exposing the response", async () => {
  const key = vi.fn(async () => "fake");
  const request: typeof fetch = async (url, init) => {
    expect(url).toBe("https://api.openai.com/v1/models");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer fake");
    return new Response("private upstream diagnostic", { status: 403 });
  };
  await expect(discoverModels("openai", null, key, request)).rejects.toMatchObject({
    status: 403,
    message: "Model catalog unavailable",
  });
});
it("filters unsupported models and duplicate IDs", async () => {
  const ids = await discoverModels(
    "openai",
    null,
    async () => "fake",
    async () =>
      Response.json({
        data: ["gpt-test", "gpt-test", "whisper-1", "gpt-realtime", "gpt-image-1"].map((id) => ({ id })),
      }),
  );
  expect(ids).toEqual(["gpt-test"]);
});
