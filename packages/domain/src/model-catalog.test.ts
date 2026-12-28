import { describe, expect, it } from "vite-plus/test";
import type { ModelRef } from "./brain";
import {
  catalogModelIds,
  effortForModel,
  EffortLevels,
  MODEL_CATALOG,
  ModelCatalogFile,
  modelCapabilities,
  modelType,
  type ModelType,
  nearestEffort,
  sameEffortAs,
  supportedEfforts,
  type ModelCatalog,
} from "./model-catalog";

const ref = (vendor: ModelRef["vendor"], model: string): ModelRef => ({ vendor, model });
const ALL = ["low", "medium", "high", "max"];

describe("Model catalog", () => {
  it("has a type in each entry of the snapshot, and an Effort level for each chat Model", () => {
    const entries = Object.entries(MODEL_CATALOG);
    expect(entries.length).toBeGreaterThan(80);
    for (const [id, { effort, type }] of entries) {
      expect(id).toMatch(/^(openai|anthropic|google)\/[a-z0-9.-]+$/);
      expect(type).toBeTruthy();
      if (type === "chat") expect(Object.keys(EffortLevels.parse(effort)).length).toBeGreaterThan(0);
    }
  });

  it.each<[ModelRef["vendor"], string, string[]]>([
    ["openai", "gpt-5.5", ALL],
    ["openai", "GPT-6 Luna", ALL],
    ["openai", "o3-pro-2025-06-10", ALL],
    ["openai", "gpt-5.5-pro", ["medium", "high", "max"]],
    ["openai", "gpt-5-pro-2025-10-06", ["high"]],
    ["google", "models/gemini-3-pro-preview", ["low", "high", "max"]],
    ["google", "gemini-3.1-pro-preview", ALL],
    ["google", "gemini-2.5-flash-preview-09-2025", ALL],
    ["anthropic", "claude-haiku-4-5-20251001", ALL],
    ["anthropic", "claude-opus-5-9", ALL],
    ["openrouter", "anthropic/claude-sonnet-4.5:beta", ALL],
    ["vercel-ai-gateway", "openai/gpt-5-mini", ALL],
  ])("knows the levels of %s %s", (vendor, model, levels) => {
    expect(supportedEfforts(ref(vendor, model))).toEqual(levels);
  });

  it.each<[ModelRef["vendor"], string]>([
    ["openai", "gpt-4.1"],
    ["openai", "gpt-5-chat-latest"],
    ["openai", "gpt-5-search-api"],
    ["google", "gemini-2.0-flash"],
    ["google", "gemini-2.5-flash-image"],
    ["google", "gemini-2.5-flash-preview-tts"],
    ["anthropic", "claude-opus-4-1"],
    ["anthropic", "claude-opus-4-20250514"],
    ["openrouter", "meta-llama/llama-4-scout"],
    ["openrouter", "claude-opus-5-5"],
    ["workers-ai", "@cf/openai/gpt-oss-120b"],
    ["openai-compatible", "gpt-5.5"],
  ])("knows no levels for %s %s", (vendor, model) => {
    expect(supportedEfforts(ref(vendor, model))).toEqual([]);
    expect(nearestEffort(ref(vendor, model), "high")).toBeNull();
    expect(effortForModel(ref(vendor, model), "high")).toBeNull();
  });

  it("selects the nearest supported level, for the screen and for the request", () => {
    const pro = ref("openai", "gpt-5.5-pro");
    expect(nearestEffort(pro, "low")).toBe("medium");
    expect(effortForModel(pro, "low")).toBe("medium");
    expect(nearestEffort(ref("openai", "gpt-5-pro"), "max")).toBe("high");
    // `Low` and `High` are equally near: the lower level uses fewer tokens.
    expect(nearestEffort(ref("google", "gemini-3-pro-preview"), "medium")).toBe("low");
  });

  it("knows when `Max` and `High` give the same result", () => {
    expect(sameEffortAs(ref("openai", "gpt-5.5"), "max")).toBe("high");
    expect(effortForModel(ref("openai", "gpt-5.5"), "max")).toBe("high");
    expect(sameEffortAs(ref("openai", "gpt-5.5"), "high")).toBeNull();
    expect(sameEffortAs(ref("anthropic", "claude-opus-5-5"), "max")).toBeNull();
    expect(effortForModel(ref("anthropic", "claude-opus-5-5"), "max")).toBe("max");
    expect(sameEffortAs(ref("openai", "gpt-4.1"), "max")).toBeNull();
  });

  it("lists the Models of one vendor", () => {
    const catalog: ModelCatalog = {
      "openai/gpt-9": { effort: null, suggested: true },
      "openai/gpt-8": { effort: null },
      "workers-ai/@cf/example/one": { effort: null },
      "openrouter/auto": { effort: null, suggested: true },
    };
    expect(catalogModelIds("openai", catalog)).toEqual(["gpt-9", "gpt-8"]);
    expect(catalogModelIds("openai", catalog, "suggested")).toEqual(["gpt-9"]);
    expect(catalogModelIds("workers-ai", catalog)).toEqual(["@cf/example/one"]);
    // Their live list is public, and their IDs start with the original vendor.
    expect(catalogModelIds("openrouter", catalog)).toEqual([]);
    // The snapshot suggests nothing: it must not add rows to the picker of a User.
    expect(catalogModelIds("openai", MODEL_CATALOG, "suggested")).toEqual([]);
    expect(catalogModelIds("anthropic", MODEL_CATALOG)).toContain("claude-opus-5-5");
  });

  it("reads a different catalog in place of the snapshot", () => {
    const catalog: ModelCatalog = { "openai/gpt-9": { effort: { low: "minimal", high: "xhigh" } } };
    expect(supportedEfforts(ref("openai", "gpt-9"), catalog)).toEqual(["low", "high"]);
    expect(effortForModel(ref("openai", "gpt-9"), "max", catalog)).toBe("xhigh");
    expect(modelCapabilities(ref("openai", "gpt-5.5"), catalog)).toBeNull();
  });
});

describe("Model type", () => {
  it.each<[ModelRef["vendor"], string, ModelType]>([
    ["openai", "gpt-5.5", "chat"],
    ["openai", "gpt-4.1", "chat"],
    ["openai", "gpt-image-1.5", "image"],
    ["openai", "chatgpt-image-latest", "image"],
    ["openai", "dall-e-3", "image"],
    ["openai", "gpt-4o-mini-tts-2025-12-15", "speech"],
    ["openai", "gpt-4o-transcribe", "transcription"],
    ["openai", "whisper-1", "transcription"],
    ["openai", "gpt-realtime-mini", "realtime"],
    ["openai", "gpt-4o-audio-preview", "other"],
    ["openai", "gpt-audio", "other"],
    ["openai", "o3-deep-research", "other"],
    ["openai", "o4-mini-deep-research-2025-06-26", "other"],
    ["google", "deep-research-preview-04-2026", "other"],
    // Answers a chat request.
    ["openrouter", "perplexity/sonar-deep-research", "chat"],
    ["google", "models/gemini-3-pro-image", "image"],
    ["google", "imagen-4.0-generate-001", "image"],
    ["google", "gemini-2.5-flash-preview-tts", "speech"],
    ["google", "gemini-3.1-flash-live-preview", "realtime"],
    ["google", "gemini-embedding-001", "other"],
    ["openrouter", "typesafe/jev-1.16", "decision"],
    ["openrouter", "typesafe/jev-router", "chat"],
    ["openrouter", "openai/gpt-image-2", "image"],
    ["workers-ai", "@cf/meta/llama-4-scout", "chat"],
    // The ID of a custom provider can be any text.
    ["openai-compatible", "my-image-tts", "chat"],
  ])("of %s %s is %s without vendor data", (vendor, model, type) => {
    expect(modelType(ref(vendor, model))).toBe(type);
  });

  it("uses the Model catalog, then the vendor, then the Model ID", () => {
    const flux = ref("openrouter", "example/flux");
    expect(modelType(flux)).toBe("chat");
    expect(modelType(flux, MODEL_CATALOG, "image")).toBe("image");
    expect(modelType(flux, { "example/flux": { effort: null, type: "speech" } }, "image")).toBe("speech");
    // An entry without a type, from before this field.
    expect(modelType(flux, { "example/flux": { effort: null } }, "image")).toBe("image");
    // Vendors list live voice as speech, and research agents as language Models.
    expect(modelType(ref("vercel-ai-gateway", "elevenlabs/scribe-v2-realtime"), MODEL_CATALOG, "transcription")).toBe(
      "realtime",
    );
    expect(modelType(ref("vercel-ai-gateway", "openai/o3-deep-research"), MODEL_CATALOG, "chat")).toBe("other");
    expect(modelType(ref("openrouter", "bytedance-seed/seed-audio-1-5"), MODEL_CATALOG, "speech")).toBe("speech");
  });

  it("is optional in the remote file, and an unknown type hides only its Model", () => {
    const { models } = ModelCatalogFile.parse({
      version: 1,
      models: {
        "openai/gpt-9": { effort: null },
        "openai/gpt-9-paint": { effort: null, type: "image", suggested: true },
        "openai/gpt-9-smell": { effort: null, type: "smell", suggested: true },
      },
    });
    const types = ["gpt-9", "gpt-9-paint", "gpt-9-smell"].map((id) => modelType(ref("openai", id), models));
    expect(types).toEqual(["chat", "image", "other"]);
    // A Model that is not for chat starts off.
    expect(catalogModelIds("openai", models, "suggested")).toEqual([]);
  });
});
