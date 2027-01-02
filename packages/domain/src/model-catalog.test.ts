import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";
import { modelKey, type ClaudeOptions, type CodexOptions, type ModelRef } from "./brain";
import {
  catalogModelIds,
  claudeCommand,
  claudeCapabilities,
  codexCommand,
  codexCapabilities,
  effortForModel,
  effortForNewModel,
  EffortLevels,
  isSpecialModel,
  MODEL_CATALOG,
  ModelCapabilities,
  ModelCatalogFile,
  modelCapabilities,
  modelMaxInput,
  modelReleaseDate,
  modelStop,
  modelType,
  type ModelType,
  nearestEffort,
  sameEffortAs,
  sortProviderModels,
  supportedEfforts,
  supportsFast,
  withRemoteModels,
  type ModelCatalog,
} from "./model-catalog";

const ref = (vendor: ModelRef["vendor"], model: string): ModelRef => ({ vendor, model });
const ALL = ["low", "medium", "high", "extra", "max"];
/** The vendor has no `xhigh`. */
const NO_EXTRA = ["low", "medium", "high", "max"];
/** The vendor has `xhigh` and no `max`. */
const TO_EXTRA = ["low", "medium", "high", "extra"];
/** The Models that have Fast and no Effort. */
const NO_EFFORT = ["gpt-4o", "gpt-4o-mini", "gpt-4.1", "gpt-4.1-mini"].map((id) => `openai/${id}`);

describe("Model catalog", () => {
  it("has a type in each entry of the snapshot, and an Effort level for each chat Model with Effort", () => {
    const entries = Object.entries(MODEL_CATALOG);
    expect(entries.length).toBeGreaterThan(80);
    for (const [id, { effort, type, extra }] of entries) {
      expect(id).toMatch(/^(openai|anthropic|google)\/[a-z0-9.-]+$/);
      expect(type).toBeTruthy();
      if (extra) expect(extra).toBe("xhigh");
      if (NO_EFFORT.includes(id)) expect(effort).toBeNull();
      else if (type === "chat") expect(Object.keys(EffortLevels.parse(effort)).length).toBeGreaterThan(0);
    }
  });

  it.each<[ModelRef["vendor"], string, string[]]>([
    ["openai", "gpt-5.5", TO_EXTRA],
    ["openai", "gpt-5.4-nano", TO_EXTRA],
    ["openai", "GPT-6 Luna", ALL],
    ["openai", "o3-pro-2025-06-10", NO_EXTRA],
    ["openai", "gpt-5.1", NO_EXTRA],
    ["openai", "gpt-5.5-pro", ["medium", "high", "extra"]],
    ["openai", "gpt-5-pro-2025-10-06", ["high"]],
    ["google", "models/gemini-3-pro-preview", ["low", "high", "max"]],
    ["google", "gemini-3.1-pro-preview", NO_EXTRA],
    ["google", "gemini-2.5-flash-preview-09-2025", NO_EXTRA],
    ["google", "gemini-4-neon", TO_EXTRA],
    ["google", "gemini-4-carbon", NO_EXTRA],
    ["anthropic", "claude-haiku-4-5-20251001", NO_EXTRA],
    ["anthropic", "claude-sonnet-4-6", NO_EXTRA],
    ["anthropic", "claude-opus-5-9", ALL],
    ["openrouter", "anthropic/claude-sonnet-4.5:beta", NO_EXTRA],
    ["openrouter", "google/gemini-4-neon", TO_EXTRA],
    ["vercel-ai-gateway", "openai/gpt-5-mini", NO_EXTRA],
    ["vercel-ai-gateway", "anthropic/claude-opus-5.6", ALL],
    // Its documents change each level above `low` to `high` for Gemini.
    ["vercel-ai-gateway", "google/gemini-4-neon", NO_EXTRA],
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
    const catalog: ModelCatalog = { "openai/gpt-9": { effort: { low: "low", max: "max" } } };
    expect(nearestEffort(ref("openai", "gpt-9"), "high", catalog)).toBe("max");
  });

  it("changes `Extra` to `High` for a Model without it", () => {
    for (const model of [ref("anthropic", "claude-sonnet-4-6"), ref("openai", "gpt-5-mini")]) {
      expect(nearestEffort(model, "extra")).toBe("high");
      expect(effortForModel(model, "extra")).toBe("high");
    }
    expect(effortForModel(ref("openai", "gpt-4.1"), "extra")).toBeNull();
    expect(effortForModel(ref("anthropic", "claude-opus-5-6"), "extra")).toBe("xhigh");
  });

  it("keeps a saved `Max` and its request when the Model has `Extra` and no `max`", () => {
    const model = ref("openai", "gpt-5.5");
    expect(supportedEfforts(model, undefined, "max")).toEqual(ALL);
    expect(nearestEffort(model, "max")).toBe("max");
    // A new choice goes to the highest level that the User can select.
    expect(effortForNewModel(model, "max")).toBe("extra");
    expect(effortForNewModel(ref("openai", "gpt-5-mini"), "max")).toBe("max");
  });

  it("knows when `Max` and `High` give the same result", () => {
    expect(sameEffortAs(ref("openai", "gpt-5.5"), "max")).toBe("high");
    expect(effortForModel(ref("openai", "gpt-5.5"), "max")).toBe("high");
    expect(sameEffortAs(ref("openai", "gpt-5.5"), "high")).toBeNull();
    expect(sameEffortAs(ref("anthropic", "claude-opus-5-5"), "max")).toBeNull();
    expect(effortForModel(ref("anthropic", "claude-opus-5-5"), "max")).toBe("max");
    expect(sameEffortAs(ref("openai", "gpt-4.1"), "max")).toBeNull();
  });

  it.each<[ModelRef["vendor"], string, boolean]>([
    ["openai", "gpt-6.3-astra", true],
    ["openai", "gpt-4.1-2025-04-14", true],
    ["openai", "gpt-5.4-nano", false],
    ["openai", "gpt-5.5-pro", false],
    ["anthropic", "claude-opus-5-5", true],
    ["anthropic", "claude-opus-5", false],
    ["anthropic", "claude-opus-5-6", false],
    ["openrouter", "openai/gpt-5.5", true],
    ["openrouter", "openai/gpt-4o", false],
    ["openrouter", "anthropic/claude-fable-5.2", true],
    ["openrouter", "anthropic/claude-opus-5.6", false],
    // No document confirms a field for these.
    ["google", "gemini-helium", false],
    ["vercel-ai-gateway", "openai/gpt-5.5", false],
    ["openai-compatible", "gpt-5.5", false],
    ["workers-ai", "@cf/openai/gpt-oss-120b", false],
  ])("Fast at %s %s: %s", (vendor, model, fast) => {
    expect(supportsFast(ref(vendor, model))).toBe(fast);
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

describe("Coding Agent options", () => {
  it("Claude Code has `Extra` and `Max` for Sonnet and Opus, no Effort for Haiku, and no Fast", () => {
    for (const model of ["sonnet", "opus"] as const) {
      expect(claudeCapabilities(model)).toMatchObject({ efforts: ALL, fast: false });
      expect(claudeCapabilities(model).sameAs("max")).toBeNull();
    }
    expect(claudeCapabilities("haiku")).toMatchObject({ efforts: [], fast: false });
  });

  it.each<[string | undefined, string[], string | null, boolean]>([
    // Duck Bot does not know the Model, so `Max` stays at the level that each Codex Model has.
    [undefined, ALL, "extra", false],
    ["codex-next", ALL, "extra", false],
    ["gpt-5.5", ALL, "extra", false],
    ["gpt-5.1", ["low", "medium", "high"], null, false],
    ["gpt-6.3-astra", ALL, null, true],
    ["gpt-6-luna", ALL, null, true],
    ["gpt-5.6-sol", ALL, null, false],
  ])("Codex with the Model %s", (model, efforts, max, fast) => {
    const options = codexCapabilities(model);
    expect(options).toMatchObject({ efforts, fast });
    expect(options.sameAs("max")).toBe(max);
  });

  it.each<[ClaudeOptions, object]>([
    [
      { model: "opus", effort: "medium" },
      { model: "opus", effort: "medium" },
    ],
    [
      { model: "opus", effort: "high", exactEffort: "extra" },
      { model: "opus", effort: "xhigh" },
    ],
    [
      { model: "sonnet", effort: "high", exactEffort: "max" },
      { model: "sonnet", effort: "max" },
    ],
    [{ model: "haiku", effort: "high", exactEffort: "max" }, { model: "haiku" }],
    [{ model: "sonnet" }, { model: "sonnet" }],
  ])("the Claude Code command of %o", (saved, command) => {
    expect(claudeCommand(saved)).toEqual(command);
  });

  it.each<[CodexOptions, object]>([
    [{}, {}],
    [{ effort: "low" }, { effort: "low" }],
    [{ effort: "high", exactEffort: "extra" }, { effort: "xhigh" }],
    [{ effort: "high", exactEffort: "max" }, { effort: "xhigh" }],
    [
      { model: "gpt-6-sol", effort: "high", exactEffort: "max", speed: "fast" },
      { model: "gpt-6-sol", effort: "max", speed: "fast" },
    ],
    // The new Model has none of the saved options.
    [
      { model: "gpt-5.1", effort: "high", exactEffort: "extra", speed: "fast" },
      { model: "gpt-5.1", effort: "high" },
    ],
    [{ speed: "fast" }, {}],
  ])("the Codex command of %o", (saved, command) => {
    expect(codexCommand(saved)).toEqual(command);
  });
});

describe("The remote file and an older version", () => {
  const file = {
    version: 1,
    models: {
      "openai/gpt-9": { effort: { low: "low", high: "high", max: "max" }, extra: "xhigh", fast: true },
      "openai/gpt-9-new": { effort: { high: "high" }, extra: "ultra", fast: "very" },
    },
  };

  it("reads `extra` and `fast`, and an unknown value hides only that option", () => {
    const { models } = ModelCatalogFile.parse(file);
    expect(supportedEfforts(ref("openai", "gpt-9"), models)).toEqual(["low", "high", "extra", "max"]);
    expect(supportsFast(ref("openai", "gpt-9"), models)).toBe(true);
    expect(supportedEfforts(ref("openai", "gpt-9-new"), models)).toEqual(["high"]);
    expect(supportsFast(ref("openai", "gpt-9-new"), models)).toBe(false);
  });

  it("is a file that the parser before these options reads", () => {
    const released = z.object({
      version: z.literal(1),
      models: z.record(
        z.string(),
        z.object({
          effort: z
            .partialRecord(
              z.enum(["low", "medium", "high", "max"]),
              z.enum(["minimal", "low", "medium", "high", "xhigh", "max"]),
            )
            .nullable(),
        }),
      ),
    });
    expect(released.parse(file).models["openai/gpt-9"]).toEqual({ effort: { low: "low", high: "high", max: "max" } });
    // The server sends its catalog to each app, also to an older one.
    released.parse({ version: 1, models: JSON.parse(JSON.stringify(MODEL_CATALOG)) });
  });
});

describe("The stop date of a Model", () => {
  const CHECKED = new Date("2026-12-29T12:00:00Z");
  const at = (time: string) => new Date(time);

  it("counts to the end of the day in UTC", () => {
    const tts = (now: string) => modelStop(ref("openai", "tts-1"), at(now));
    expect(tts("2026-12-29T00:00:00Z")).toEqual({ day: "6 January 2027", stopped: false, soon: true, use: undefined });
    expect(tts("2027-01-06T23:59:59.999Z")?.stopped).toBe(false);
    expect(tts("2027-01-07T00:00:00Z")?.stopped).toBe(true);
    const later = (now: string) => modelStop(ref("openai", "gpt-5.1"), at(now))?.soon;
    expect([later("2026-12-29T00:00:00Z"), later("2027-01-02T00:00:00Z")]).toEqual([false, true]);
  });

  it("covers a dated snapshot, and not a later version or a different vendor", () => {
    for (const id of ["gpt-5", "GPT-5", "gpt-5-2025-08-07"])
      expect(modelStop(ref("openai", id), CHECKED)).toMatchObject({ stopped: true, use: "gpt-6.2-sol" });
    expect(modelStop(ref("anthropic", "claude-sonnet-4-5-20250929"), CHECKED)?.stopped).toBe(true);
    for (const id of ["gpt-5.9", "gpt-5-other", "gpt-5.5"]) expect(modelStop(ref("openai", id), CHECKED)).toBeNull();
    expect(modelStop(ref("openrouter", "openai/gpt-5"), CHECKED)).toBeNull();
    expect(modelStop(ref("vercel-ai-gateway", "openai/gpt-5"), CHECKED)).toBeNull();
  });

  it("names a replacement that does not stop before the Model or soon", () => {
    for (const [key, { stops }] of Object.entries(MODEL_CATALOG)) {
      if (!stops?.use) continue;
      const vendor = key.split("/")[0] as ModelRef["vendor"];
      expect(modelStop(ref(vendor, stops.use), CHECKED)?.soon ?? false, `${key} -> ${stops.use}`).toBe(false);
    }
  });

  it("keeps the Effort levels of a stopped Model, and does not suggest it", () => {
    expect(supportedEfforts(ref("openai", "gpt-5-mini"))).toEqual(NO_EXTRA);
    const ids = catalogModelIds("openai", MODEL_CATALOG, undefined, CHECKED);
    expect(ids).toContain("gpt-6-luna");
    for (const id of ["gpt-5-mini", "gpt-4.1", "gpt-5.5-mini"]) expect(ids).not.toContain(id);
    // The vendor can have this Model later.
    const file = { "openai/gpt-6.2-sol-pro": { effort: null, type: "chat" as const, suggested: true } };
    expect(catalogModelIds("openai", file, "suggested", CHECKED)).toEqual(["gpt-6.2-sol-pro"]);
    // The date did not come yet.
    expect(catalogModelIds("openai", MODEL_CATALOG, undefined, at("2026-01-01T00:00:00Z"))).toContain("gpt-4.1");
  });

  it("comes from the remote file, and an older version ignores it", () => {
    const file = {
      version: 1,
      models: {
        "openai/gpt-9": { effort: { high: "high" }, stops: { on: "2027-02-01", use: "gpt-10" } },
        "openrouter/acme/duck": { effort: null, stops: { on: "2027-02-01" } },
        "openai/gpt-9-bad": { effort: { high: "high" }, stops: { on: "soon" } },
      },
    };
    const { models } = ModelCatalogFile.parse(file);
    const now = at("2027-02-02T00:00:00Z");
    expect(modelStop(ref("openai", "gpt-9"), now, models)).toMatchObject({ stopped: true, use: "gpt-10" });
    expect(modelStop(ref("openrouter", "acme/duck"), now, models)?.stopped).toBe(true);
    expect(modelStop(ref("openai", "gpt-9-bad"), now, models)).toBeNull();
    expect(supportedEfforts(ref("openai", "gpt-9-bad"), models)).toEqual(["high"]);
    // The parser of the last release has these fields.
    const released = z.object({
      version: z.literal(1),
      models: z.record(z.string(), ModelCapabilities.omit({ stops: true })),
    });
    expect(released.parse(file).models["openai/gpt-9"]).toEqual({ effort: { high: "high" } });
    released.parse({ version: 1, models: JSON.parse(JSON.stringify(MODEL_CATALOG)) });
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

describe("Token limits and release dates", () => {
  const NO_SNAPSHOT_DATA = new Set([
    "anthropic/claude-mythos-5",
    "anthropic/claude-mythos-5-1",
    "anthropic/claude-mythos-5-2",
    "anthropic/claude-mythos-preview",
    "openai/gpt-5.6-cyber",
    "openai/gpt-5.5-mini",
  ]);
  const ROLLING_ALIASES = new Set([
    "google/gemini-pro-latest",
    "google/gemini-flash-latest",
    "google/gemini-flash-lite-latest",
  ]);

  it("has token limits and a YYYY-MM-DD release date for each OpenAI, Anthropic, and Google chat Model in the snapshot", () => {
    for (const [id, caps] of Object.entries(MODEL_CATALOG)) {
      if (caps.type !== "chat") continue;
      if (NO_SNAPSHOT_DATA.has(id)) {
        expect(caps.contextWindow, id).toBeUndefined();
        expect(caps.released, id).toBeUndefined();
        continue;
      }
      expect(caps.contextWindow, id).toBeGreaterThan(0);
      expect(Number.isInteger(caps.contextWindow), id).toBe(true);
      expect(caps.maxOutput, id).toBeGreaterThan(0);
      expect(Number.isInteger(caps.maxOutput), id).toBe(true);
      if (ROLLING_ALIASES.has(id)) {
        // Rolling `-latest` aliases have no fixed release date.
        expect(caps.released, id).toBeUndefined();
      } else {
        expect(caps.released, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    }
  });

  it("computes maximum input from maxInput, or contextWindow minus maxOutput, and never returns zero or negative", () => {
    const catalog: ModelCatalog = {
      "openai/explicit": { effort: null, contextWindow: 1_050_000, maxInput: 922_000, maxOutput: 128_000 },
      "anthropic/derived": { effort: null, contextWindow: 1_000_000, maxOutput: 128_000 },
      "openai/ctx-only": { effort: null, contextWindow: 32_000 },
      "openai/equal": { effort: null, contextWindow: 128_000, maxOutput: 128_000 },
      "openai/inverted": { effort: null, contextWindow: 32_000, maxOutput: 64_000 },
      "openai/empty": { effort: null },
    };
    expect(modelMaxInput(ref("openai", "explicit"), catalog)).toBe(922_000);
    expect(modelMaxInput(ref("anthropic", "derived"), catalog)).toBe(872_000);
    expect(modelMaxInput(ref("openai", "ctx-only"), catalog)).toBe(32_000);
    expect(modelMaxInput(ref("openai", "equal"), catalog)).toBeNull();
    expect(modelMaxInput(ref("openai", "inverted"), catalog)).toBeNull();
    expect(modelMaxInput(ref("openai", "empty"), catalog)).toBeNull();
  });

  it("resolves maximum input for direct, OpenRouter, AI Gateway, custom, stopped, and unknown Models", () => {
    // Direct providers, including dated snapshots and canonical names
    expect(modelMaxInput(ref("openai", "gpt-5.4"))).toBe(922_000);
    expect(modelMaxInput(ref("openai", "GPT-6 Luna"))).toBe(922_000);
    expect(modelMaxInput(ref("openai", "gpt-5-mini-2025-08-07"))).toBe(272_000);
    expect(modelMaxInput(ref("anthropic", "claude-opus-5-6"))).toBe(872_000);
    expect(modelMaxInput(ref("anthropic", "claude-haiku-4-5-20251001"))).toBe(136_000);
    expect(modelMaxInput(ref("google", "gemini-4-neon"))).toBe(983_040);
    expect(modelMaxInput(ref("google", "models/gemini-2.5-flash"))).toBe(983_040);

    // Stopped Models keep their token limits
    expect(modelMaxInput(ref("openai", "gpt-5"))).toBe(272_000);
    expect(modelMaxInput(ref("anthropic", "claude-sonnet-4-5"))).toBe(136_000);
    expect(modelMaxInput(ref("google", "gemini-2.5-pro"))).toBe(983_040);

    // OpenRouter and Vercel AI Gateway IDs
    expect(modelMaxInput(ref("openrouter", "openai/gpt-5.4"))).toBe(922_000);
    expect(modelMaxInput(ref("openrouter", "anthropic/claude-sonnet-4.5:free"))).toBe(136_000);
    expect(modelMaxInput(ref("vercel-ai-gateway", "anthropic/claude-opus-5.6"))).toBe(872_000);
    // Live-list fallback for Models not in the snapshot
    expect(
      modelMaxInput(ref("openrouter", "moonshotai/kimi-k3.2-flash"), MODEL_CATALOG, {
        contextWindow: 1_048_576,
        maxOutput: 943_718,
      }),
    ).toBe(104_858);
    expect(
      modelMaxInput(ref("workers-ai", "@cf/cloudflare/clef"), MODEL_CATALOG, {
        contextWindow: 65_536,
      }),
    ).toBe(65_536);

    // When both catalog and live list give a limit, the smaller one wins (e.g., a gateway with a smaller window)
    expect(
      modelMaxInput(ref("openrouter", "anthropic/claude-opus-5.6"), MODEL_CATALOG, {
        contextWindow: 200_000,
        maxOutput: 64_000,
      }),
    ).toBe(136_000);
    expect(
      modelMaxInput(ref("vercel-ai-gateway", "openai/gpt-4o"), MODEL_CATALOG, {
        contextWindow: 200_000,
        maxOutput: 16_384,
      }),
    ).toBe(111_616);

    // Custom providers and unknown Models return null
    expect(modelMaxInput(ref("openai-compatible", "custom_abcdefghijklmnop/gpt-5.4"))).toBeNull();
    expect(modelMaxInput(ref("openai-compatible", "gpt-5.4"))).toBeNull();
    expect(modelMaxInput(ref("openai", "unknown-model-999"))).toBeNull();
    expect(modelMaxInput(ref("openrouter", "unknown/model"))).toBeNull();
  });

  it("resolves release dates and leaves rolling aliases without a date", () => {
    expect(modelReleaseDate(ref("openai", "gpt-5.4"))).toBe("2026-03-05");
    expect(modelReleaseDate(ref("anthropic", "claude-opus-5-6"))).toBe("2026-12-21");
    expect(modelReleaseDate(ref("google", "gemini-flash-latest"))).toBeNull();
    expect(modelReleaseDate(ref("openrouter", "unknown/model"), MODEL_CATALOG, { released: "2026-08-01" })).toBe(
      "2026-08-01",
    );
    expect(modelReleaseDate(ref("openai", "unknown-model-999"))).toBeNull();
  });

  it("drops only invalid new fields in the remote file, not the Model or the full file", () => {
    const file = {
      version: 1,
      models: {
        "openai/bad-fields": {
          effort: { high: "high" },
          contextWindow: "128000",
          maxInput: 0,
          maxOutput: -100,
          released: "2026-02-30",
        },
        "openai/bad-numbers": {
          effort: { low: "low" },
          contextWindow: 128.5,
          maxInput: Number.POSITIVE_INFINITY,
          maxOutput: Number.NaN,
          released: "2099-01-01",
        },
        "openai/valid-new": {
          effort: { high: "high" },
          contextWindow: 200_000,
          maxInput: 150_000,
          maxOutput: 50_000,
          released: "2026-11-01",
        },
      },
    };
    const { models } = ModelCatalogFile.parse(file);
    expect(supportedEfforts(ref("openai", "bad-fields"), models)).toEqual(["high"]);
    expect(models["openai/bad-fields"]?.contextWindow).toBeUndefined();
    expect(models["openai/bad-fields"]?.maxInput).toBeUndefined();
    expect(models["openai/bad-fields"]?.maxOutput).toBeUndefined();
    expect(models["openai/bad-fields"]?.released).toBeUndefined();

    expect(supportedEfforts(ref("openai", "bad-numbers"), models)).toEqual(["low"]);
    expect(models["openai/bad-numbers"]?.contextWindow).toBeUndefined();
    expect(models["openai/bad-numbers"]?.maxInput).toBeUndefined();
    expect(models["openai/bad-numbers"]?.maxOutput).toBeUndefined();
    expect(models["openai/bad-numbers"]?.released).toBeUndefined();

    expect(modelMaxInput(ref("openai", "valid-new"), models)).toBe(150_000);
    expect(modelReleaseDate(ref("openai", "valid-new"), models)).toBe("2026-11-01");
  });

  it("is accepted by the schema from origin/main before these fields", () => {
    const originMainCapabilities = ModelCapabilities.omit({
      contextWindow: true,
      maxInput: true,
      maxOutput: true,
      released: true,
    });
    const originMainFile = z.object({
      version: z.literal(1),
      models: z.record(
        z
          .string()
          .max(200)
          .regex(/^[a-z0-9-]+\/[\w@][\w@.:/-]*$/i),
        originMainCapabilities,
      ),
    });
    const fileWithNewFields = {
      version: 1,
      models: {
        "openai/gpt-9": {
          effort: { high: "high" },
          contextWindow: 500_000,
          maxInput: 400_000,
          maxOutput: 100_000,
          released: "2026-12-01",
        },
      },
    };
    expect(originMainFile.parse(fileWithNewFields).models["openai/gpt-9"]).toEqual({ effort: { high: "high" } });
    originMainFile.parse({ version: 1, models: JSON.parse(JSON.stringify(MODEL_CATALOG)) });
  });

  it("merges remote overrides one field at a time over the snapshot", () => {
    const merged = withRemoteModels(
      ModelCatalogFile.parse({
        version: 1,
        models: {
          "openai/gpt-5.4": {
            effort: { low: "low", medium: "medium", high: "high", max: "high" },
            maxInput: 900_000,
          },
          "anthropic/claude-opus-5-6": {
            effort: { low: "low", medium: "medium", high: "high", max: "max" },
            contextWindow: -1,
            released: "2026-12-22",
          },
        },
      }),
    );
    // Remote maxInput replaces snapshot maxInput, while snapshot contextWindow, maxOutput, released, fast stay.
    expect(merged["openai/gpt-5.4"]?.maxInput).toBe(900_000);
    expect(merged["openai/gpt-5.4"]?.contextWindow).toBe(1_050_000);
    expect(merged["openai/gpt-5.4"]?.maxOutput).toBe(128_000);
    expect(merged["openai/gpt-5.4"]?.released).toBe("2026-03-05");
    expect(merged["openai/gpt-5.4"]?.fast).toBe(true);
    // Invalid remote contextWindow is dropped, so snapshot contextWindow stays while valid remote released overrides.
    expect(merged["anthropic/claude-opus-5-6"]?.contextWindow).toBe(1_000_000);
    expect(merged["anthropic/claude-opus-5-6"]?.released).toBe("2026-12-22");
  });
});

describe("Special variants and provider Model order (#500)", () => {
  const CHECKED = new Date("2026-12-29T12:00:00Z");

  it("marks special variants in the catalog and excludes them from suggestions", () => {
    const special = [
      ref("openai", "gpt-6-astra-healthcare"),
      ref("openai", "gpt-6-luna-healthcare"),
      ref("openai", "gpt-6.1-sol-healthcare"),
      ref("openai", "gpt-6.1-terra-healthcare"),
      ref("openai", "gpt-6.2-astra-healthcare"),
      ref("openai", "gpt-6.2-sol-healthcare"),
      ref("openai", "gpt-6.3-astra-healthcare"),
      ref("openai", "gpt-5.6-cyber"),
      ref("google", "gemini-3.1-pro-preview-customtools"),
      // Dated snapshot and gateway IDs inherit the flag from the catalog entry.
      ref("openai", "gpt-6.3-astra-healthcare-2026-12-11"),
      ref("openrouter", "openai/gpt-6.3-astra-healthcare"),
    ];
    for (const r of special) expect(isSpecialModel(r), modelKey(r)).toBe(true);

    const normal = [
      ref("openai", "gpt-6.3-astra"),
      ref("openai", "gpt-6-luna"),
      ref("anthropic", "claude-opus-5-6"),
      ref("google", "gemini-4-carbon"),
      ref("openai", "gpt-5.5"),
    ];
    for (const r of normal) expect(isSpecialModel(r), modelKey(r)).toBe(false);

    // Special variants are never suggested, even if suggested: true is set.
    const withRemote = withRemoteModels(
      ModelCatalogFile.parse({
        version: 1,
        models: {
          "openai/gpt-6.3-astra-healthcare": { effort: { high: "high" }, suggested: true },
          "openai/gpt-9-medical": { effort: { high: "high" }, suggested: true, special: true },
          "openai/gpt-9-normal": { effort: { high: "high" }, suggested: true, special: "yes" as unknown as boolean },
        },
      }),
    );
    expect(isSpecialModel(ref("openai", "gpt-9-medical"), withRemote)).toBe(true);
    expect(isSpecialModel(ref("openai", "gpt-9-normal"), withRemote)).toBe(false);
    expect(catalogModelIds("openai", withRemote, "suggested", CHECKED)).toEqual(["gpt-9-normal"]);
  });

  it("orders favorites, selected, active newest-to-oldest, undated by name, Stops soon, then Stopped", () => {
    const models = [
      { id: "gpt-5-mini" }, // Stopped (2026-12-11)
      { id: "gpt-4o" }, // Stops soon (2027-01-14)
      { id: "gpt-4.1" }, // Stops soon (2027-01-14, newer release than gpt-4o)
      { id: "gpt-zeta-undated" }, // Active, no date
      { id: "gpt-alpha-undated" }, // Active, no date
      { id: "gpt-5.4" }, // Active, 2026-03-05
      { id: "gpt-6.3-astra" }, // Active, 2026-12-11
      { id: "gpt-5.5" }, // Active, 2026-04-23
      { id: "gpt-5.1" }, // Stops on 2027-04-01 (> 90 days from 2026-12-29 -> still active!)
    ];
    const sorted = sortProviderModels("openai", models, {
      catalog: MODEL_CATALOG,
      now: CHECKED,
      selected: "gpt-5-mini",
      favorites: new Set([modelKey(ref("openai", "gpt-4o"))]),
    });
    expect(sorted.map((m) => m.id)).toEqual([
      "gpt-4o", // favorite (keeps top place even though Stops soon)
      "gpt-5-mini", // selected (keeps top place even though Stopped)
      "gpt-6.3-astra", // active 2026-12-11
      "gpt-5.5", // active 2026-04-23
      "gpt-5.4", // active 2026-03-05
      "gpt-5.1", // active 2025-11-13 (stop date > 90 days away)
      "gpt-alpha-undated", // active undated, alphabetical
      "gpt-zeta-undated", // active undated, alphabetical
      "gpt-4.1", // Stops soon (2027-01-14)
    ]);
  });

  it("places Stops soon before Stopped and never depends on server input order", () => {
    const models = [
      { id: "gpt-5" }, // Stopped 2026-12-11, released 2025-08-07
      { id: "o1" }, // Stopped 2026-10-23, released 2024-12-05
      { id: "gpt-4o" }, // Stops soon 2027-01-14, released 2024-05-13
      { id: "gpt-4.1" }, // Stops soon 2027-01-14, released 2025-04-14
      { id: "gpt-4.1-mini" }, // Stops soon 2027-01-14, released 2025-04-14 (equal date with gpt-4.1)
    ];
    const forward = sortProviderModels("openai", models, { now: CHECKED }).map((m) => m.id);
    const reversed = sortProviderModels("openai", [...models].reverse(), { now: CHECKED }).map((m) => m.id);
    const expected = ["gpt-4.1", "gpt-4.1-mini", "gpt-4o", "gpt-5", "o1"];
    expect(forward).toEqual(expected);
    expect(reversed).toEqual(expected);
  });

  it("breaks equal release dates deterministically by display name then ID", () => {
    // Anthropic claude-opus-5-6 and claude-sonnet-5-6 share 2026-12-21.
    const a = [{ id: "claude-sonnet-5-6" }, { id: "claude-opus-5-6" }];
    const b = [{ id: "claude-opus-5-6" }, { id: "claude-sonnet-5-6" }];
    const label = (id: string) => (id === "claude-opus-5-6" ? "Opus 5.6" : "Sonnet 5.6");
    expect(sortProviderModels("anthropic", a, { now: CHECKED, label }).map((m) => m.id)).toEqual([
      "claude-opus-5-6",
      "claude-sonnet-5-6",
    ]);
    expect(sortProviderModels("anthropic", b, { now: CHECKED, label }).map((m) => m.id)).toEqual([
      "claude-opus-5-6",
      "claude-sonnet-5-6",
    ]);
  });

  it("uses live-list release dates for OpenRouter and Vercel AI Gateway, and sorts by name when dates are absent", () => {
    const live = [
      { id: "acme/old-model", released: "2025-01-10" },
      { id: "acme/new-model", released: "2026-11-20" },
      { id: "acme/undated-b" },
      { id: "acme/undated-a" },
    ];
    expect(sortProviderModels("openrouter", live, { now: CHECKED }).map((m) => m.id)).toEqual([
      "acme/new-model",
      "acme/old-model",
      "acme/undated-a",
      "acme/undated-b",
    ]);
    // Older server without dates: sorts cleanly by name.
    const noDates = [{ id: "acme/zeta" }, { id: "acme/alpha" }, { id: "acme/mid" }];
    expect(sortProviderModels("vercel-ai-gateway", noDates, { now: CHECKED }).map((m) => m.id)).toEqual([
      "acme/alpha",
      "acme/mid",
      "acme/zeta",
    ]);
  });
});
