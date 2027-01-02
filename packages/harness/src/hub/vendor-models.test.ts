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
        { name: "@cf/example/voice", task: { name: "Text-to-Speech" } },
        { name: "@cf/example/ears", task: { name: "Automatic Speech Recognition" } },
        { name: "@cf/example/paint", task: { name: "Text-to-Image" } },
      ],
    });
  });
  expect(ids).toEqual([
    { id: "@cf/example/model", type: "chat" },
    { id: "@cf/example/voice", type: "speech" },
    { id: "@cf/example/ears", type: "transcription" },
    { id: "@cf/example/paint", type: "image" },
  ]);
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
        { id: "openai/chat-that-paints", type: "language", modalities: { output: ["text", "image"] } },
        { id: "typesafe-ai/jev", type: "evaluation" },
        { id: "other/embed", type: "embedding" },
        { id: "other/film", type: "video" },
        { id: "other/live", type: "realtime" },
        { id: "other/scribe-realtime", type: "transcription" },
      ],
    });
  });
  expect(ids).toEqual([
    { id: "openai/test", type: "chat" },
    { id: "other", type: "image" },
    { id: "openai/chat-that-paints", type: "image" },
    { id: "typesafe-ai/jev", type: "decision" },
  ]);
  expect(key).not.toHaveBeenCalled();
  expect(
    resolveModelEndpoint({ AI_GATEWAY_URL: "https://example.org" }, { vendor: "vercel-ai-gateway", model: ids[0]!.id }),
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
it("keeps each type that the User can see, without duplicates", async () => {
  const ids = await discoverModels(
    "openai",
    null,
    async () => "fake",
    async () =>
      Response.json({
        data: [
          "gpt-test",
          "gpt-test",
          "whisper-1",
          "gpt-realtime",
          "gpt-image-1",
          "text-embedding-3-small",
          "sora-2",
        ].map((id) => ({ id })),
      }),
  );
  // OpenAI gives no type: `modelType()` reads the Model catalog and the ID.
  expect(ids).toEqual([{ id: "gpt-test" }, { id: "whisper-1" }, { id: "gpt-realtime" }, { id: "gpt-image-1" }]);
});
it("asks OpenRouter for each type, and reads the main output", async () => {
  const model = (id: string, ...output_modalities: string[]) => ({ id, architecture: { output_modalities } });
  const ids = await discoverModels(
    "openrouter",
    null,
    async () => "fake",
    async (url) => {
      expect(url).toBe(
        "https://openrouter.ai/api/v1/models?output_modalities=text,image,speech,transcription,decisions",
      );
      return Response.json({
        data: [
          model("example/chat", "text"),
          model("openrouter/auto", "text", "image"),
          model("example/banana", "image", "text"),
          model("typesafe/jev-1.16", "decisions"),
          model("example/film", "video"),
        ],
      });
    },
  );
  expect(ids.map((m) => `${m.id} ${m.type}`)).toEqual([
    "example/chat chat",
    "openrouter/auto chat",
    "example/banana image",
    "typesafe/jev-1.16 decision",
  ]);
});

it("lists only the speech Models of ElevenLabs, with its own key header (#216)", async () => {
  const request: typeof fetch = async (url, init) => {
    expect(url).toBe("https://api.elevenlabs.io/v1/models");
    const headers = new Headers(init?.headers);
    expect([headers.get("xi-api-key"), headers.get("authorization")]).toEqual(["fake", null]);
    return Response.json([
      { model_id: "eleven_v4", name: "Eleven v4", can_do_text_to_speech: true },
      { model_id: "eleven_voice_changer_v2", can_do_text_to_speech: false },
    ]);
  };
  expect(await discoverModels("elevenlabs", null, async () => "fake", request)).toEqual([
    { id: "eleven_v4", type: "speech" },
  ]);
});

it("reads context window, maximum output, and release date from OpenRouter, Vercel AI Gateway, and Workers AI", async () => {
  const or = await discoverModels(
    "openrouter",
    null,
    async () => "fake",
    async () =>
      Response.json({
        data: [
          {
            id: "river/river-1-base",
            context_length: 1_048_576,
            created: 1_798_811_598,
            top_provider: { max_completion_tokens: 131_072 },
            architecture: { output_modalities: ["text"] },
          },
          {
            id: "example/invalid",
            context_length: 0,
            created: -5,
            top_provider: { max_completion_tokens: null },
            architecture: { output_modalities: ["text"] },
          },
        ],
      }),
  );
  expect(or).toEqual([
    {
      id: "river/river-1-base",
      type: "chat",
      contextWindow: 1_048_576,
      maxOutput: 131_072,
      released: "2027-01-01",
    },
    { id: "example/invalid", type: "chat" },
  ]);

  const vg = await discoverModels(
    "vercel-ai-gateway",
    null,
    async () => "fake",
    async () =>
      Response.json({
        data: [
          {
            id: "alibaba/qwen-3-14b",
            type: "language",
            context_window: 40_960,
            max_tokens: 16_384,
            released: 1_745_798_400,
            created: 1_755_815_280,
          },
        ],
      }),
  );
  expect(vg).toEqual([
    {
      id: "alibaba/qwen-3-14b",
      type: "chat",
      contextWindow: 40_960,
      maxOutput: 16_384,
      released: "2025-04-28",
    },
  ]);

  const wai = await discoverModels(
    "workers-ai",
    base,
    async () => "fake",
    async () =>
      Response.json({
        result: [
          {
            name: "@cf/cloudflare/clef",
            task: { name: "Text Generation" },
            properties: [
              { property_id: "context_window", value: "65536" },
              { property_id: "vision", value: "true" },
            ],
          },
        ],
      }),
  );
  expect(wai).toEqual([{ id: "@cf/cloudflare/clef", type: "chat", contextWindow: 65_536 }]);
});
