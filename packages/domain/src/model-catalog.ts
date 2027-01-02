import { z } from "zod";

import {
  canonicalModelId,
  mediaModelType,
  supportsAdvancedModel,
  Effort,
  effortOf,
  SPEECH_ONLY_VENDORS,
  type ClaudeOptions,
  type CodexOptions,
  modelKey,
  type ModelRef,
  type ModelVendor,
} from "./brain";
import { DAY_MS } from "./clock";
import { customModel } from "./custom-provider";

/** The Effort values that vendors accept in a request, from lowest to highest. */
export const VendorEffortValue = z.enum(["minimal", "low", "medium", "high", "xhigh", "max"]);
export type VendorEffortValue = z.infer<typeof VendorEffortValue>;

/**
 * The Effort levels of one Model, and the vendor value of each level. A level that is absent is not
 * supported. Two levels with one value give the same result.
 */
export const EffortLevels = z.partialRecord(Effort, VendorEffortValue);
export type EffortLevels = z.infer<typeof EffortLevels>;

/**
 * What a Model is for. `chat` is for the Main, Background, and Backup Model. `other` (for example embeddings and video) has no function in Duck Bot.
 */
export const ModelType = z.enum(["chat", "image", "speech", "transcription", "decision", "realtime", "other"]);
export type ModelType = z.infer<typeof ModelType>;

/** The types that the User sees, in the order of the provider page. */
export const VISIBLE_MODEL_TYPES = ["chat", "image", "speech", "transcription", "decision", "realtime"] as const;
export type VisibleModelType = (typeof VISIBLE_MODEL_TYPES)[number];

export const isVisibleModelType = (type: ModelType, ref: ModelRef): type is VisibleModelType =>
  (VISIBLE_MODEL_TYPES as readonly ModelType[]).includes(type) &&
  (type !== "realtime" || supportsAdvancedModel(type, ref));

/** An optional type in saved data and in the remote file. A type from a newer version hides its Model. */
export const OptionalModelType = ModelType.optional().catch("other");

/** Positive whole-number token count. Invalid values drop only this field. */
export const OptionalTokenLimit = z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional().catch(undefined);

const MIN_RELEASE_DATE = "2020-01-01";
const MAX_FUTURE_RELEASE_MS = 366 * DAY_MS;

/** Fixed `YYYY-MM-DD` release date, not far in the future. Invalid values drop only this field. */
export const OptionalReleaseDate = z.iso
  .date()
  .refine((d) => d >= MIN_RELEASE_DATE && Date.parse(`${d}T00:00:00Z`) <= Date.now() + MAX_FUTURE_RELEASE_MS)
  .optional()
  .catch(undefined);

/** The last day of a Model at its own vendor, and the Model ID that the vendor names in its place. */
export const ModelStopDate = z.object({
  on: z.iso.date(),
  use: z.string().min(1).max(200).optional().catch(undefined),
});

/**
 * What one Model can do. `effort: null`: the Model takes no Effort. An older parser refuses an unknown level in `effort`,
 * and ignores an unknown field. So `Extra` has a field of its own, here and in the remote file.
 */
export const ModelCapabilities = z.object({
  effort: EffortLevels.nullable(),
  /** The vendor value of `Extra`. Absent: the Model does not have this level. */
  extra: VendorEffortValue.optional().catch(undefined),
  /** The Model has a Fast speed in the API of its vendor. */
  fast: z.boolean().optional().catch(undefined),
  /** The picker offers this Model to each User of its vendor, until the User turns it off. */
  suggested: z.boolean().optional(),
  /** Absent: `modelType()` uses the live list of the vendor, then the Model ID. */
  type: OptionalModelType,
  /** The vendor stops this Model. Read it with `modelStop()`: it is only for this vendor and this Model ID. */
  stops: ModelStopDate.optional().catch(undefined),
  /** Total token window of the Model. */
  contextWindow: OptionalTokenLimit,
  /** Maximum input tokens. Absent: `modelMaxInput()` uses `contextWindow - maxOutput`. */
  maxInput: OptionalTokenLimit,
  /** Maximum output tokens. */
  maxOutput: OptionalTokenLimit,
  /** Vendor release date (`YYYY-MM-DD`). Absent for rolling aliases and Models without a date. */
  released: OptionalReleaseDate,
  /** A special variant (for example a healthcare Model). Not suggested in the default list, but search finds it. */
  special: z.boolean().optional().catch(undefined),
});
export type ModelCapabilities = z.infer<typeof ModelCapabilities>;

/** Model capabilities by `<original vendor>/<Model ID>`, for example `anthropic/claude-sonnet-5-5`. */
export const ModelCatalog = z.record(
  z
    .string()
    .max(200)
    .regex(/^[a-z0-9-]+\/[\w@][\w@.:/-]*$/i),
  ModelCapabilities,
);
export type ModelCatalog = Readonly<z.infer<typeof ModelCatalog>>;

/**
 * The remote file (`catalog/model-catalog.v1.json`). It has capabilities only: other fields, for
 * example an address, are dropped. A server refuses the full file when one entry is not valid. A
 * change that an old server cannot read needs a new version and a new file.
 */
export const ModelCatalogFile = z.object({
  version: z.literal(1),
  models: ModelCatalog.refine((models) => Object.keys(models).length <= 2000, { error: "Too many Models" }),
});
export type ModelCatalogFile = z.infer<typeof ModelCatalogFile>;

const LOW_TO_MAX: EffortLevels = { low: "low", medium: "medium", high: "high", max: "max" };
/** The vendor has no `max` for these Models. */
const LOW_TO_HIGH: EffortLevels = { low: "low", medium: "medium", high: "high", max: "high" };
const MEDIUM_TO_HIGH: EffortLevels = { medium: "medium", high: "high", max: "high" };

/**
 * The offline snapshot. A Model that is not here has no Effort. `Extra` is `xhigh` at each vendor. Checked on 28 December
 * 2026, and for `Extra` on 29 December 2026, against:
 * - https://platform.claude.com/docs/en/build-with-claude/effort
 * - https://developers.openai.com/api/docs/guides/reasoning and the page of each Model
 * - https://aistudio.google.com/docs/thinking and https://aistudio.google.com/docs/openai
 * - https://generativelanguage.googleapis.com/$discovery/rest?version=v1beta (`XHIGH` in `generateContent`)
 * - https://openrouter.ai/docs/guides/best-practices/reasoning-tokens
 * - https://vercel.com/docs/ai-gateway/models-and-providers/reasoning
 * - https://models.dev/api.json (`reasoning_options`) and `@tanstack/ai-openai`, for the full list of Model IDs
 */
const SNAPSHOT: [vendor: "anthropic" | "openai" | "google", levels: EffortLevels, ids: string, extra?: "extra"][] = [
  [
    "anthropic",
    LOW_TO_MAX,
    `claude-fable-5 claude-fable-5-1 claude-fable-5-2 claude-fable-5-2-fast
     claude-mythos-5 claude-mythos-5-1 claude-mythos-5-2
     claude-opus-4-7 claude-opus-4-8 claude-opus-5 claude-opus-5-fast claude-opus-5-5
     claude-opus-5-5-fast claude-opus-5-6
     claude-sonnet-5 claude-sonnet-5-5 claude-sonnet-5-6 claude-haiku-5-5`,
    "extra",
  ],
  ["anthropic", LOW_TO_MAX, "claude-mythos-preview claude-opus-4-6 claude-sonnet-4-6"],
  // Sonnet 4.5 and Haiku 4.5 take a token budget. The adapter has one for each level up to `high`.
  ["anthropic", LOW_TO_HIGH, "claude-opus-4-5 claude-sonnet-4-5 claude-haiku-4-5"],
  [
    "openai",
    LOW_TO_MAX,
    `gpt-5.6 gpt-5.6-cyber gpt-5.6-luna gpt-5.6-luna-fast gpt-5.6-luna-pro gpt-5.6-sol gpt-5.6-sol-fast gpt-5.6-sol-pro
     gpt-5.6-terra gpt-5.6-terra-fast gpt-5.6-terra-pro
     gpt-6-astra gpt-6-astra-fast gpt-6-astra-pro gpt-6-astra-healthcare
     gpt-6-luna gpt-6-luna-fast gpt-6-luna-pro gpt-6-luna-healthcare gpt-6-sol gpt-6-sol-fast gpt-6-sol-pro
     gpt-6.1-sol gpt-6.1-sol-fast gpt-6.1-sol-pro gpt-6.1-sol-healthcare
     gpt-6.1-terra gpt-6.1-terra-fast gpt-6.1-terra-pro gpt-6.1-terra-healthcare
     gpt-6.2-astra gpt-6.2-astra-fast gpt-6.2-astra-pro gpt-6.2-astra-healthcare
     gpt-6.2-sol gpt-6.2-sol-fast gpt-6.2-sol-pro gpt-6.2-sol-healthcare
     gpt-6.3-astra gpt-6.3-astra-fast gpt-6.3-astra-healthcare`,
    "extra",
  ],
  [
    "openai",
    LOW_TO_HIGH,
    `o1 o1-pro o3 o3-pro o3-mini o4-mini
     gpt-5 gpt-5-mini gpt-5-nano gpt-5-codex
     gpt-5.1 gpt-5.1-codex gpt-5.1-codex-max gpt-5.1-codex-mini gpt-5.1-thinking gpt-5.1-thinking-fast
     gpt-5.5-mini`,
  ],
  // `xhigh` is the highest level of these Models. A saved `Max` keeps its earlier value, `high`.
  [
    "openai",
    LOW_TO_HIGH,
    `gpt-5.2 gpt-5.2-fast gpt-5.2-codex gpt-5.3-codex gpt-5.3-codex-fast
     gpt-5.4 gpt-5.4-fast gpt-5.4-mini gpt-5.4-mini-fast gpt-5.4-nano gpt-5.5 gpt-5.5-fast`,
    "extra",
  ],
  ["openai", MEDIUM_TO_HIGH, "gpt-5.2-pro gpt-5.4-pro gpt-5.5-pro", "extra"],
  ["openai", { high: "high" }, "gpt-5-pro"],
  [
    "google",
    LOW_TO_HIGH,
    `gemini-2.5-pro gemini-2.5-flash gemini-2.5-flash-lite
     gemini-3-pro gemini-3-flash gemini-3.1-pro gemini-3.1-pro-preview-customtools gemini-3.1-flash-lite
     gemini-3.5-flash gemini-3.5-flash-lite gemini-3.6-flash gemini-3.7-flash gemini-3.8-flash
     gemini-4-argon gemini-4-carbon gemini-4-neon-fast
     gemini-pro-latest gemini-flash-latest gemini-flash-lite-latest`,
  ],
  ["google", LOW_TO_HIGH, "gemini-4-hydrogen gemini-4-neon gemini-helium", "extra"],
  ["google", { low: "low", high: "high", max: "high" }, "gemini-3-pro-preview"],
];

const keys = (vendor: ModelVendor, ids: string) => ids.split(/\s+/).map((id) => `${vendor}/${id}`);

/**
 * The Models with a Fast speed. Checked on 29 December 2026 against:
 * - https://developers.openai.com/api/docs/guides/fast-mode and https://developers.openai.com/api/docs/pricing
 * - https://platform.claude.com/docs/en/build-with-claude/fast-mode. Opus 5 needs a separate agreement with Anthropic.
 * - https://openrouter.ai/docs/guides/features/service-tiers and the endpoint list of each Model at OpenRouter
 *
 * Google has priority processing, but its page confirms it only for the Interactions API, which chat does not use.
 */
const FAST = new Set([
  ...keys("anthropic", "claude-fable-5-2 claude-mythos-5-2 claude-opus-5-5"),
  ...keys(
    "openai",
    `gpt-4o gpt-4o-mini gpt-4.1 gpt-4.1-mini gpt-5.1 gpt-5.2 gpt-5.3-codex gpt-5.4 gpt-5.4-mini gpt-5.5
     gpt-5.6-luna gpt-5.6-sol gpt-5.6-terra
     gpt-6-astra gpt-6-astra-healthcare gpt-6-luna gpt-6-luna-healthcare gpt-6-sol
     gpt-6.1-sol gpt-6.1-sol-healthcare gpt-6.1-terra gpt-6.1-terra-healthcare
     gpt-6.2-astra gpt-6.2-astra-healthcare gpt-6.2-sol gpt-6.2-sol-healthcare
     gpt-6.3-astra gpt-6.3-astra-healthcare`,
  ),
]);

/**
 * Models that are not for chat. Checked on 28 December 2026 against the Model lists of
 * `@tanstack/ai-openai` and `@tanstack/ai-gemini`. The Image Models: `pictures.ts`.
 */
const NOT_FOR_CHAT: [vendor: "openai" | "google", type: ModelType, ids: string][] = [
  [
    "openai",
    "image",
    `gpt-image-2 gpt-image-2.5-flare gpt-image-2.5-sunburst
     gpt-image-2.6-flare gpt-image-2.6-sunburst`,
  ],
  ["openai", "speech", "gpt-4o-mini-tts tts-1 tts-1-hd"],
  [
    "openai",
    "transcription",
    "gpt-4o-transcribe gpt-4o-mini-transcribe gpt-4o-transcribe-diarize gpt-transcribe whisper-1",
  ],
  [
    "google",
    "image",
    `gemini-nano-banana-3 gemini-nano-banana-2.1 gemini-3.1-flash-image gemini-3.1-flash-lite-image
     gemini-3-pro-image gemini-2.5-flash-image`,
  ],
  [
    "google",
    "speech",
    `gemini-3.8-flash-tts gemini-3.8-flash-lite-tts gemini-3.1-flash-tts-preview gemini-2.5-flash-preview-tts
     gemini-2.5-pro-preview-tts`,
  ],
];

/**
 * The Models above that their vendor stopped or stops. Checked on 29 December 2026 against:
 * - https://developers.openai.com/api/docs/deprecations
 * - https://platform.claude.com/docs/en/about-claude/model-deprecations
 * - https://ai.google.dev/gemini-api/docs/deprecations. Google calls its dates the earliest possible ones. It continues to
 *   answer for `gemini-2.5-pro`, `gemini-2.5-flash`, and `gemini-4-argon`, with the Model in `use`.
 *
 * A stopped Model stays in the snapshot: a saved Model Slot needs its Effort levels. The Speech Models of OpenAI have no
 * replacement, because `gpt-realtime-2.1-mini` needs the Realtime API.
 */
const STOPS: [vendor: "anthropic" | "openai" | "google", on: string, use: string | undefined, ids: string][] = [
  ["anthropic", "2026-11-30", "claude-sonnet-5-6", "claude-sonnet-4-5"],
  ["anthropic", "2027-01-22", "claude-opus-5-6", "claude-opus-4-5"],
  ["openai", "2026-07-23", "gpt-5.6-sol", "gpt-5-codex gpt-5.1-codex gpt-5.1-codex-max gpt-5.2-codex"],
  ["openai", "2026-07-23", "gpt-5.6-terra", "gpt-5.1-codex-mini"],
  ["openai", "2026-10-23", "gpt-5.6-sol", "o1 o1-pro o3-mini"],
  ["openai", "2026-10-23", "gpt-5.6-terra", "o4-mini"],
  ["openai", "2026-12-11", "gpt-6.2-sol", "o3 o3-pro gpt-5 gpt-5-pro"],
  ["openai", "2026-12-11", "gpt-6.1-terra", "gpt-5-mini"],
  ["openai", "2026-12-11", "gpt-6-luna", "gpt-5-nano"],
  ["openai", "2027-01-06", undefined, "tts-1 tts-1-hd gpt-4o-mini-tts"],
  ["openai", "2027-01-14", "gpt-6-luna", "gpt-4o gpt-4o-mini gpt-4.1 gpt-4.1-mini"],
  ["openai", "2027-02-10", "gpt-image-2.6-sunburst", "gpt-image-2"],
  [
    "openai",
    "2027-02-26",
    "gpt-transcribe",
    "whisper-1 gpt-4o-transcribe gpt-4o-mini-transcribe gpt-4o-transcribe-diarize",
  ],
  ["openai", "2027-04-01", "gpt-6.2-sol", "gpt-5.1 gpt-5.3-codex"],
  ["openai", "2027-04-01", "gpt-6-luna", "gpt-5.4-nano"],
  ["google", "2026-03-09", "gemini-3.1-pro-preview", "gemini-3-pro-preview"],
  ["google", "2026-12-01", "gemini-3.8-flash", "gemini-2.5-pro"],
  ["google", "2026-12-01", "gemini-3.5-flash-lite", "gemini-2.5-flash"],
  ["google", "2026-12-15", "gemini-4-carbon", "gemini-4-argon"],
  [
    "google",
    "2027-01-30",
    "gemini-3.8-flash-tts",
    "gemini-3.1-flash-tts-preview gemini-2.5-flash-preview-tts gemini-2.5-pro-preview-tts",
  ],
  ["google", "2027-03-15", "gemini-3.1-flash-lite-image", "gemini-2.5-flash-image"],
  ["google", "2027-05-07", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
];
const STOP_DATES = new Map(
  STOPS.flatMap(([vendor, on, use, ids]) => keys(vendor, ids).map((key) => [key, { on, use }])),
);

/**
 * Models above that only OpenRouter or Vercel AI Gateway has with this ID, or that the vendor does not list. They keep their
 * Effort levels, but they are not in a list of suggestions, unless the remote file has `suggested`. Checked on 29 December 2026 against the Model list of each vendor.
 */
const NOT_AT_VENDOR = new Set([
  ...keys("anthropic", "claude-fable-5-2-fast claude-opus-5-fast claude-opus-5-5-fast"),
  ...keys(
    "openai",
    `gpt-5.1-thinking gpt-5.1-thinking-fast gpt-5.2-fast gpt-5.3-codex-fast gpt-5.4-fast gpt-5.4-mini-fast
     gpt-5.5-fast gpt-5.5-mini gpt-5.6-luna-fast gpt-5.6-luna-pro gpt-5.6-sol-fast gpt-5.6-sol-pro gpt-5.6-terra-fast
     gpt-5.6-terra-pro gpt-6-astra-fast gpt-6-astra-pro gpt-6-luna-fast gpt-6-luna-pro gpt-6-sol-fast gpt-6-sol-pro
     gpt-6.1-sol-fast gpt-6.1-sol-pro gpt-6.1-terra-fast gpt-6.1-terra-pro gpt-6.2-astra-fast gpt-6.2-astra-pro
     gpt-6.2-sol-fast gpt-6.2-sol-pro gpt-6.3-astra-fast`,
  ),
  ...keys("google", "gemini-3-pro gemini-3-flash gemini-3.1-pro gemini-4-neon-fast"),
]);

/**
 * Special variants in the snapshot. They keep their capabilities, but they are not suggested in the default
 * picker list unless selected or favorited. Search still finds them.
 */
const SPECIAL_VARIANTS = new Set([
  ...keys(
    "openai",
    `gpt-5.6-cyber
     gpt-6-astra-healthcare gpt-6-luna-healthcare gpt-6.1-sol-healthcare gpt-6.1-terra-healthcare
     gpt-6.2-astra-healthcare gpt-6.2-sol-healthcare gpt-6.3-astra-healthcare`,
  ),
  ...keys("google", "gemini-3.1-pro-preview-customtools"),
]);

/**
 * Token limits and release dates of chat Models from https://models.dev/api.json (checked on 2 January 2027).
 *
 * - Rolling Google `-latest` aliases (`gemini-pro-latest`, `gemini-flash-latest`, `gemini-flash-lite-latest`) omit
 *   `released` on purpose because Google moves their target over time.
 * - Six chat Models are absent from `models.dev/api.json` and therefore have no snapshot limits or release date:
 *   `anthropic/claude-mythos-5`, `anthropic/claude-mythos-5-1`, `anthropic/claude-mythos-5-2`,
 *   `anthropic/claude-mythos-preview`, `openai/gpt-5.6-cyber` (restricted/limited-access Models), and
 *   `openai/gpt-5.5-mini` (not listed in `models.dev/api.json`).
 * - Gateway `-fast`/`-pro` variants and stopped OpenAI/Google Models come from secondary provider sections in
 *   `models.dev/api.json` (`openrouter`, `vercel`, `poe`, `anyapi`, `opencode`).
 */
const LIMITS_AND_DATES: Record<
  string,
  [contextWindow: number, maxOutput: number, released?: string, maxInput?: number]
> = {
  "anthropic/claude-fable-5": [1000000, 128000, "2026-06-07"],
  "anthropic/claude-fable-5-1": [1000000, 128000, "2026-09-01"],
  "anthropic/claude-fable-5-2": [1000000, 128000, "2026-11-09"],
  "anthropic/claude-fable-5-2-fast": [1000000, 128000, "2026-11-09"],
  "anthropic/claude-opus-4-7": [1000000, 128000, "2026-04-14"],
  "anthropic/claude-opus-4-8": [1000000, 128000, "2026-05-28"],
  "anthropic/claude-opus-5": [1000000, 128000, "2026-07-24"],
  "anthropic/claude-opus-5-fast": [1000000, 128000, "2026-07-24"],
  "anthropic/claude-opus-5-5": [1000000, 128000, "2026-09-22"],
  "anthropic/claude-opus-5-5-fast": [1000000, 128000, "2026-09-22"],
  "anthropic/claude-opus-5-6": [1000000, 128000, "2026-12-21"],
  "anthropic/claude-sonnet-5": [1000000, 128000, "2026-06-29"],
  "anthropic/claude-sonnet-5-5": [1000000, 128000, "2026-09-28"],
  "anthropic/claude-sonnet-5-6": [1000000, 128000, "2026-12-21"],
  "anthropic/claude-haiku-5-5": [1000000, 128000, "2026-10-07"],
  "anthropic/claude-opus-4-6": [1000000, 128000, "2026-02-04"],
  "anthropic/claude-sonnet-4-6": [1000000, 128000, "2026-02-17"],
  "anthropic/claude-opus-4-5": [200000, 64000, "2025-11-24"],
  // 200,000 without the beta header, which Duck Bot does not send.
  "anthropic/claude-sonnet-4-5": [200000, 64000, "2025-09-29"],
  "anthropic/claude-haiku-4-5": [200000, 64000, "2025-10-15"],
  "openai/gpt-5.6": [1050000, 128000, "2026-07-09", 922000],
  "openai/gpt-5.6-luna": [1050000, 128000, "2026-07-09", 922000],
  "openai/gpt-5.6-luna-fast": [1050000, 128000, "2026-07-09", 922000],
  "openai/gpt-5.6-luna-pro": [1050000, 128000, "2026-07-09", 922000],
  "openai/gpt-5.6-sol": [1050000, 128000, "2026-07-09", 922000],
  "openai/gpt-5.6-sol-fast": [1050000, 128000, "2026-07-09", 922000],
  "openai/gpt-5.6-sol-pro": [1050000, 128000, "2026-07-09", 922000],
  "openai/gpt-5.6-terra": [1050000, 128000, "2026-07-09", 922000],
  "openai/gpt-5.6-terra-fast": [1050000, 128000, "2026-07-09", 922000],
  "openai/gpt-5.6-terra-pro": [1050000, 128000, "2026-07-09", 922000],
  "openai/gpt-6-astra": [1050000, 128000, "2026-09-04", 922000],
  "openai/gpt-6-astra-fast": [1050000, 128000, "2026-09-04", 922000],
  "openai/gpt-6-astra-pro": [1050000, 128000, "2026-09-04", 922000],
  "openai/gpt-6-astra-healthcare": [1050000, 128000, "2026-11-24", 922000],
  "openai/gpt-6-luna": [1050000, 128000, "2026-09-22", 922000],
  "openai/gpt-6-luna-fast": [1050000, 128000, "2026-09-22", 922000],
  "openai/gpt-6-luna-pro": [1050000, 128000, "2026-09-22", 922000],
  "openai/gpt-6-luna-healthcare": [1050000, 128000, "2026-12-11", 922000],
  "openai/gpt-6-sol": [1050000, 128000, "2026-09-22", 922000],
  "openai/gpt-6-sol-fast": [1050000, 128000, "2026-09-22", 922000],
  "openai/gpt-6-sol-pro": [1050000, 128000, "2026-09-22", 922000],
  "openai/gpt-6.1-sol": [1050000, 128000, "2026-09-29", 922000],
  "openai/gpt-6.1-sol-fast": [1050000, 128000, "2026-09-29", 922000],
  "openai/gpt-6.1-sol-pro": [1050000, 128000, "2026-09-29", 922000],
  "openai/gpt-6.1-sol-healthcare": [1050000, 128000, "2026-11-24", 922000],
  "openai/gpt-6.1-terra": [1050000, 128000, "2026-10-26", 922000],
  "openai/gpt-6.1-terra-fast": [1050000, 128000, "2026-10-26", 922000],
  "openai/gpt-6.1-terra-pro": [1050000, 128000, "2026-10-26", 922000],
  "openai/gpt-6.1-terra-healthcare": [1050000, 128000, "2026-12-11", 922000],
  "openai/gpt-6.2-astra": [1050000, 128000, "2026-11-17", 922000],
  "openai/gpt-6.2-astra-fast": [1050000, 128000, "2026-11-17", 922000],
  "openai/gpt-6.2-astra-pro": [1050000, 128000, "2026-11-17", 922000],
  "openai/gpt-6.2-astra-healthcare": [1050000, 128000, "2026-11-24", 922000],
  "openai/gpt-6.2-sol": [1050000, 128000, "2026-11-17", 922000],
  "openai/gpt-6.2-sol-fast": [1050000, 128000, "2026-11-17", 922000],
  "openai/gpt-6.2-sol-pro": [1050000, 128000, "2026-11-17", 922000],
  "openai/gpt-6.2-sol-healthcare": [1050000, 128000, "2026-11-24", 922000],
  "openai/gpt-6.3-astra": [1050000, 128000, "2026-12-11", 922000],
  "openai/gpt-6.3-astra-fast": [1050000, 128000, "2026-12-11", 922000],
  "openai/gpt-6.3-astra-healthcare": [1050000, 128000, "2026-12-11", 922000],
  "openai/o1": [200000, 100000, "2024-12-05"],
  "openai/o1-pro": [200000, 100000, "2025-03-19"],
  "openai/o3": [200000, 100000, "2025-04-16"],
  "openai/o3-pro": [200000, 100000, "2025-06-10"],
  "openai/o3-mini": [200000, 100000, "2024-12-20", 100000],
  "openai/o4-mini": [200000, 100000, "2025-04-16"],
  "openai/gpt-5": [400000, 128000, "2025-08-07", 272000],
  "openai/gpt-5-mini": [400000, 128000, "2025-08-07", 272000],
  "openai/gpt-5-nano": [400000, 128000, "2025-08-07", 272000],
  "openai/gpt-5-codex": [400000, 128000, "2025-09-15", 272000],
  "openai/gpt-5.1": [400000, 128000, "2025-11-13", 272000],
  "openai/gpt-5.1-codex": [400000, 128000, "2025-11-13", 272000],
  "openai/gpt-5.1-codex-max": [400000, 128000, "2025-11-13", 272000],
  "openai/gpt-5.1-codex-mini": [400000, 128000, "2025-11-13", 272000],
  "openai/gpt-5.1-thinking": [400000, 128000, "2025-11-12", 272000],
  "openai/gpt-5.1-thinking-fast": [400000, 128000, "2025-11-12", 272000],
  "openai/gpt-5.2": [400000, 128000, "2025-12-11", 272000],
  "openai/gpt-5.2-fast": [400000, 128000, "2025-12-11", 272000],
  "openai/gpt-5.2-codex": [400000, 128000, "2025-12-11", 272000],
  "openai/gpt-5.3-codex": [400000, 128000, "2026-02-05", 272000],
  "openai/gpt-5.3-codex-fast": [400000, 128000, "2026-02-05", 272000],
  "openai/gpt-5.4": [1050000, 128000, "2026-03-05", 922000],
  "openai/gpt-5.4-fast": [1050000, 128000, "2026-03-05", 922000],
  "openai/gpt-5.4-mini": [400000, 128000, "2026-03-17", 272000],
  "openai/gpt-5.4-mini-fast": [400000, 128000, "2026-03-17", 272000],
  "openai/gpt-5.4-nano": [400000, 128000, "2026-03-17", 272000],
  "openai/gpt-5.5": [1050000, 128000, "2026-04-23", 922000],
  "openai/gpt-5.5-fast": [1000000, 128000, "2026-04-23", 872000],
  "openai/gpt-5.2-pro": [400000, 128000, "2025-12-11", 272000],
  "openai/gpt-5.4-pro": [1050000, 128000, "2026-03-05", 922000],
  "openai/gpt-5.5-pro": [1050000, 128000, "2026-04-23", 922000],
  "openai/gpt-5-pro": [400000, 128000, "2025-10-06", 272000],
  "google/gemini-2.5-pro": [1048576, 65536, "2025-06-17"],
  "google/gemini-2.5-flash": [1048576, 65536, "2025-06-17"],
  "google/gemini-2.5-flash-lite": [1048576, 65536, "2025-07-22"],
  "google/gemini-3-pro": [1048576, 65536, "2025-11-18"],
  "google/gemini-3-flash": [1000000, 65000, "2025-12-17"],
  "google/gemini-3.1-pro": [1048576, 65536, "2026-02-19"],
  "google/gemini-3.1-pro-preview-customtools": [1048576, 65536, "2026-02-19"],
  "google/gemini-3.1-flash-lite": [1048576, 65536, "2026-05-07"],
  "google/gemini-3.5-flash": [1048576, 65536, "2026-05-19"],
  "google/gemini-3.5-flash-lite": [1048576, 65536, "2026-07-21"],
  "google/gemini-3.6-flash": [1048576, 65536, "2026-07-21"],
  "google/gemini-3.7-flash": [1048576, 65536, "2026-08-13"],
  "google/gemini-3.8-flash": [1048576, 65536, "2026-09-02"],
  "google/gemini-4-argon": [1048576, 65536, "2026-10-13"],
  "google/gemini-4-carbon": [1048576, 65536, "2026-11-10"],
  "google/gemini-4-neon-fast": [1048576, 65536, "2026-11-18"],
  "google/gemini-pro-latest": [1048576, 65536],
  "google/gemini-flash-latest": [1048576, 65536],
  "google/gemini-flash-lite-latest": [1048576, 65536],
  "google/gemini-4-hydrogen": [1048576, 65536, "2026-11-12"],
  "google/gemini-4-neon": [1048576, 65536, "2026-11-18"],
  "google/gemini-helium": [1048576, 65536, "2026-12-18"],
  "google/gemini-3-pro-preview": [1048576, 65536, "2025-11-18"],
  "openai/gpt-4o": [128000, 16384, "2024-05-13"],
  "openai/gpt-4o-mini": [128000, 16384, "2024-07-18"],
  "openai/gpt-4.1": [1047576, 32768, "2025-04-14"],
  "openai/gpt-4.1-mini": [1047576, 32768, "2025-04-14"],
};

const entries = (vendor: ModelVendor, ids: string, model: ModelCapabilities) =>
  keys(vendor, ids).map((key) => {
    const stops = STOP_DATES.get(key);
    const meta = LIMITS_AND_DATES[key];
    return [
      key,
      {
        ...model,
        ...(FAST.has(key) ? { fast: true } : {}),
        ...(SPECIAL_VARIANTS.has(key) ? { special: true } : {}),
        ...(stops ? { stops } : {}),
        ...(meta
          ? {
              contextWindow: meta[0],
              ...(meta[3] !== undefined ? { maxInput: meta[3] } : {}),
              maxOutput: meta[1],
              ...(meta[2] !== undefined ? { released: meta[2] } : {}),
            }
          : {}),
      },
    ] as const;
  });

export const MODEL_CATALOG: ModelCatalog = Object.fromEntries([
  ...SNAPSHOT.flatMap(([vendor, effort, ids, extra]) =>
    entries(vendor, ids, { effort, type: "chat", ...(extra ? { extra: "xhigh" } : {}) }),
  ),
  ...entries("openai", "gpt-4o gpt-4o-mini gpt-4.1 gpt-4.1-mini", { effort: null, type: "chat" }),
  ...NOT_FOR_CHAT.flatMap(([vendor, type, ids]) => entries(vendor, ids, { effort: null, type })),
]);

function mergeCapabilities(base: ModelCapabilities, override: ModelCapabilities): ModelCapabilities {
  const merged: Record<string, unknown> = { ...base };
  for (const [field, value] of Object.entries(override)) {
    if (value !== undefined) merged[field] = value;
  }
  return merged as ModelCapabilities;
}

/** The remote file, then the snapshot. A defined remote field replaces the snapshot field one at a time. */
export const withRemoteModels = (file: ModelCatalogFile): ModelCatalog => {
  const merged: Record<string, ModelCapabilities> = { ...MODEL_CATALOG };
  for (const [key, remote] of Object.entries(file.models)) {
    const base = merged[key];
    merged[key] = base ? mergeCapabilities(base, remote) : remote;
  }
  return merged;
};

/**
 * The Model IDs of one vendor that a list can offer. OpenRouter and Vercel AI Gateway have only their live
 * list. A Model that is not for chat starts off, so it is never a suggestion. A Model that stops soon is not here.
 */
export function catalogModelIds(
  vendor: ModelVendor,
  catalog: ModelCatalog,
  only?: "suggested",
  now = new Date(),
): string[] {
  if (vendor === "openrouter" || vendor === "vercel-ai-gateway") return [];
  return Object.entries(catalog).flatMap(([key, { suggested }]) => {
    if (!key.startsWith(`${vendor}/`) || (NOT_AT_VENDOR.has(key) && !suggested)) return [];
    const model = key.slice(vendor.length + 1);
    if (only && !(suggested && isChatModel({ vendor, model }, catalog) && !isSpecialModel({ vendor, model }, catalog)))
      return [];
    return modelStop({ vendor, model }, now, catalog)?.soon ? [] : [model];
  });
}

/** True when the catalog marks this Model as a special variant. */
export const isSpecialModel = (ref: ModelRef, catalog: ModelCatalog = MODEL_CATALOG): boolean =>
  modelCapabilities(ref, catalog)?.special === true;

export interface SortModelsOptions {
  catalog?: ModelCatalog;
  now?: Date;
  /** Model ID of the selected Model for this provider, if any. */
  selected?: string | null | undefined;
  /** Canonical keys (`modelKey(ref)`) of favorite Models. */
  favorites?: ReadonlySet<string> | undefined;
  /** Display name for alphabetical ordering; defaults to the last path segment of the ID. */
  label?: ((id: string) => string) | undefined;
}

const defaultModelName = (id: string) => id.split("/").pop() ?? id;

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Sorts the Models of one provider deterministically:
 * 1. Favorites (stay on top even when stopping or stopped).
 * 2. Selected Model (stays on top even when stopping or stopped).
 * 3. Active Models with a release date, newest to oldest.
 * 4. Active Models without a release date, by name.
 * 5. `Stops soon`, then `Stopped`.
 *
 * Equal dates break by display name (case-insensitive) and then raw Model ID, so server input order
 * never changes the result.
 */
export function sortProviderModels<T extends { id: string; released?: string | undefined }>(
  vendor: ModelVendor,
  models: readonly T[],
  options: SortModelsOptions = {},
): T[] {
  const catalog = options.catalog ?? MODEL_CATALOG;
  const now = options.now ?? new Date();
  const selected = options.selected ?? null;
  const favorites = options.favorites;
  const label = options.label ?? defaultModelName;
  const keyed = models.map((model) => {
    const ref: ModelRef = { vendor, model: model.id };
    const stop = modelStop(ref, now, catalog);
    const stopRank = stop?.stopped ? 2 : stop?.soon ? 1 : 0;
    const fav = favorites?.has(modelKey(ref)) ?? false;
    const isSelected = selected === model.id;
    const released = modelReleaseDate(ref, catalog, model);
    const tier = fav ? 0 : isSelected ? 1 : stopRank === 0 ? (released ? 2 : 3) : stopRank === 1 ? 4 : 5;
    return {
      model,
      tier,
      stopRank,
      released,
      name: label(model.id).toLowerCase(),
      id: model.id,
    };
  });
  keyed.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (a.stopRank !== b.stopRank) return a.stopRank - b.stopRank;
    if (a.released !== b.released) {
      if (a.released && b.released) return a.released > b.released ? -1 : 1;
      return a.released ? -1 : 1;
    }
    return compareText(a.name, b.name) || compareText(a.id, b.id);
  });
  return keyed.map((entry) => entry.model);
}

/** One form for `claude-sonnet-4.5`, `claude-sonnet-4-5`, and `Claude-Sonnet-4.5:free`. */
const catalogKey = (id: string) => id.toLowerCase().replace(/:.*$/, "").replace(/[._]/g, "-");

const indexes = new WeakMap<ModelCatalog, Map<string, ModelCapabilities>>();
function indexByKey(catalog: ModelCatalog): Map<string, ModelCapabilities> {
  let index = indexes.get(catalog);
  if (!index) {
    index = new Map(Object.entries(catalog).map(([id, model]) => [catalogKey(id), model]));
    indexes.set(catalog, index);
  }
  return index;
}

/**
 * The capabilities of one Model, or `null` when the catalog does not know it. An entry also covers
 * its dated snapshots, previews, and later point versions: `gpt-5-mini` covers `gpt-5-mini-2025-08-07`,
 * but not `gpt-5-mini-tts`. OpenRouter and Vercel AI Gateway Model IDs start with the original vendor.
 */
export function modelCapabilities(ref: ModelRef, catalog: ModelCatalog = MODEL_CATALOG): ModelCapabilities | null {
  // The User gives the levels of one exact Model: see `withCustomModels`.
  if (customModel(ref)) return catalog[modelKey(ref)] ?? null;
  const id = canonicalModelId(ref.vendor, ref.model).replace(/^models\//, "");
  const index = indexByKey(catalog);
  let key = catalogKey(ref.vendor === "openrouter" || ref.vendor === "vercel-ai-gateway" ? id : `${ref.vendor}/${id}`);
  for (;;) {
    const found = index.get(key);
    if (found) return found;
    const shorter = key.replace(/-(?:\d+|latest|preview)$/, "");
    if (shorter === key) return null;
    key = shorter;
  }
}

/** Token limits from the Model catalog or from the live list of a vendor. */
export interface ModelLimits {
  contextWindow?: number | undefined;
  maxInput?: number | undefined;
  maxOutput?: number | undefined;
}

const isPositiveInt = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

function computeMaxInput(limits: ModelLimits | null | undefined): number | null {
  if (!limits) return null;
  if (isPositiveInt(limits.maxInput)) return limits.maxInput;
  if (!isPositiveInt(limits.contextWindow)) return null;
  if (limits.maxOutput === undefined) return limits.contextWindow;
  if (!isPositiveInt(limits.maxOutput)) return null;
  const input = limits.contextWindow - limits.maxOutput;
  return input > 0 ? input : null;
}

/**
 * Maximum input tokens of a Model, or `null` when unknown. Uses `maxInput`, or `contextWindow - maxOutput`
 * (never zero or negative). Reads the Model catalog and `listed` (the live list of the vendor), and uses the
 * smaller value when both exist.
 */
export function modelMaxInput(
  ref: ModelRef,
  catalog: ModelCatalog = MODEL_CATALOG,
  listed?: ModelLimits,
): number | null {
  const fromCatalog = computeMaxInput(modelCapabilities(ref, catalog));
  const fromListed = computeMaxInput(listed);
  if (fromCatalog !== null && fromListed !== null) return Math.min(fromCatalog, fromListed);
  return fromCatalog ?? fromListed;
}

/**
 * Release date (`YYYY-MM-DD`) of a Model, or `null` when unknown or a rolling alias. Reads the Model catalog
 * first, then `listed` (the live list of the vendor).
 */
export function modelReleaseDate(
  ref: ModelRef,
  catalog: ModelCatalog = MODEL_CATALOG,
  listed?: { released?: string | undefined },
): string | null {
  const known = modelCapabilities(ref, catalog)?.released;
  if (known) return known;
  return OptionalReleaseDate.parse(listed?.released) ?? null;
}

/** No list offers a Model that stops in this time. */
const SOON_MS = 90 * DAY_MS;

export interface ModelStop {
  /** For example `6 January 2027`. */
  day: string;
  /** The day is over in UTC. The vendors give no time zone. The date can be wrong, so the vendor can still answer. */
  stopped: boolean;
  /** Stopped, or it stops in the next 90 days. */
  soon: boolean;
  /** The Model ID that the vendor names in its place. */
  use?: string | undefined;
}

/**
 * When the vendor stops a Model, for each type of Model. `null`: no date. An entry also covers its dated snapshots, but not
 * a later version: `gpt-5` stopped, and `gpt-5.9` did not. A date of OpenAI is not for the same Model at OpenRouter or
 * Vercel AI Gateway: they can use a different host.
 */
export function modelStop(ref: ModelRef, now: Date, catalog: ModelCatalog = MODEL_CATALOG): ModelStop | null {
  const index = indexByKey(catalog);
  const key = catalogKey(`${ref.vendor}/${canonicalModelId(ref.vendor, ref.model).replace(/^models\//, "")}`);
  const stops = (index.get(key) ?? index.get(key.replace(/-(?:\d{8}|\d{4}-\d{2}-\d{2})$/, "")))?.stops;
  if (!stops) return null;
  const on = new Date(`${stops.on}T00:00:00Z`);
  const left = on.getTime() + DAY_MS - now.getTime();
  return {
    day: on.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }),
    stopped: left <= 0,
    soon: left <= SOON_MS,
    use: stops.use,
  };
}

/** The type in a Model ID, for a vendor that gives no type. The first match counts. */
const TYPE_IN_ID: [type: ModelType, id: RegExp][] = [
  ["realtime", /realtime|\blive\b/],
  // The research agents of OpenAI and Google, and the Models that need sound, cannot answer a chat request.
  ["other", /embed|rerank|moderation|\bo\d(-\w+)?-deep-research|^(models\/|google\/)?deep-research|\baudio\b/],
  ["transcription", /transcri|whisper|\b(stt|asr)\b/],
  ["speech", /\btts\b/],
  ["image", /\bimage|dall-e|nano-banana/],
  ["decision", /\bdecisions?\b|\bdecider\b|\bjev(-\d|-latest|$)/],
];

/**
 * The type of a Model: the Model catalog first, then `listed` (the type in the live list of the
 * vendor), then the Model ID. An ID that says realtime or `other` is stronger than a vendor type that
 * would show the Model as speech, transcription, or chat. A Model that nothing describes is for chat, as is each Model of a
 * custom provider: its ID can be any text.
 */
export function modelType(ref: ModelRef, catalog: ModelCatalog = MODEL_CATALOG, listed?: ModelType): ModelType {
  const known = modelCapabilities(ref, catalog)?.type ?? mediaModelType(ref);
  if (known) return known;
  if (ref.vendor === "openai-compatible") return listed ?? "chat";
  if (SPEECH_ONLY_VENDORS.includes(ref.vendor)) return listed ?? "speech";
  const id = ref.model.toLowerCase();
  const inId = TYPE_IN_ID.find(([, pattern]) => pattern.test(id))?.[0] ?? "chat";
  // Vendors list live voice as speech or transcription, and research agents as language Models.
  if (inId === "realtime" || (inId === "other" && (listed ?? "chat") === "chat")) return inId;
  return listed ?? inId;
}

/** Only these Models can be the Main, Background, or Backup Model. */
export const isChatModel = (ref: ModelRef, catalog?: ModelCatalog, listed?: ModelType) =>
  modelType(ref, catalog, listed) === "chat";

/** The vendor value of each level of a Model. Vercel AI Gateway gives a Gemini Model no more than `high`. */
function modelLevels(ref: ModelRef, catalog?: ModelCatalog): EffortLevels {
  const model = modelCapabilities(ref, catalog);
  if (!model?.effort) return {};
  const extra = ref.vendor === "vercel-ai-gateway" && ref.model.startsWith("google/") ? undefined : model.extra;
  return extra ? { ...model.effort, extra } : model.effort;
}

/**
 * The levels that the User can select, lowest first. A `Max` below `Extra` is there only while it is the `saved` level:
 * the vendor has no `max`, and the request of an earlier choice must not change.
 */
function selectable(levels: EffortLevels, saved?: Effort): Effort[] {
  const { extra, max } = levels;
  const rank = (value: VendorEffortValue) => VendorEffortValue.options.indexOf(value);
  const weakMax = extra && max && rank(max) < rank(extra);
  return Effort.options.filter((e) => levels[e] && (e !== "max" || !weakMax || saved === "max"));
}

/** `Extra` is between two old levels, so it does not change which old level is nearest to a saved one. */
const RANK: Record<Effort, number> = { low: 0, medium: 1, high: 2, extra: 2.5, max: 3 };

function nearest(from: readonly Effort[], effort: Effort): Effort | null {
  const distance = (e: Effort) => Math.abs(RANK[e] - RANK[effort]);
  return from.reduce<Effort | null>((best, e) => (best === null || distance(e) < distance(best) ? e : best), null);
}

function sameLevel(levels: EffortLevels, effort: Effort): Effort | null {
  const first = Effort.options.find((e) => levels[e] && levels[e] === levels[effort]);
  return first && first !== effort ? first : null;
}

/** The Effort levels that the User can select for a Model, lowest first. Empty: the Model takes no Effort. */
export const supportedEfforts = (ref: ModelRef, catalog?: ModelCatalog, saved?: Effort): Effort[] =>
  selectable(modelLevels(ref, catalog), saved);

/** The level that a saved `effort` has at this Model: the nearest one, the lower of two. `null`: no Effort. */
export const nearestEffort = (ref: ModelRef, effort: Effort, catalog?: ModelCatalog): Effort | null =>
  nearest(supportedEfforts(ref, catalog, effort), effort);

/** The level for a Model that the User selects now, from the level of the Model before it. */
export const effortForNewModel = (ref: ModelRef, effort: Effort, catalog?: ModelCatalog): Effort | null =>
  nearest(supportedEfforts(ref, catalog), effort);

/** The lower level that gives the same vendor result as `effort`: `high` for `max` on many Models. */
export const sameEffortAs = (ref: ModelRef, effort: Effort, catalog?: ModelCatalog): Effort | null =>
  sameLevel(modelLevels(ref, catalog), effort);

/**
 * The vendor value for the request, or `null` when the Model takes no Effort: then the request must
 * not contain the field, because a vendor can reject it.
 */
export function effortForModel(ref: ModelRef, effort: Effort, catalog?: ModelCatalog): VendorEffortValue | null {
  const level = nearestEffort(ref, effort, catalog);
  return (level && modelLevels(ref, catalog)[level]) ?? null;
}

/** The vendors with a documented field for Fast in the API that chat uses. */
const FAST_VENDORS: readonly ModelVendor[] = ["openai", "anthropic", "openrouter"];

/** OpenRouter has no fast endpoint for the GPT-4 Models. */
const noFastEndpoint = (ref: ModelRef) => ref.vendor === "openrouter" && /^openai\/gpt-4/i.test(ref.model);

/** True when the User can select Fast for a Model. A saved Fast has no function for a different Model. */
export const supportsFast = (ref: ModelRef, catalog?: ModelCatalog): boolean =>
  FAST_VENDORS.includes(ref.vendor) && !noFastEndpoint(ref) && modelCapabilities(ref, catalog)?.fast === true;

// ------------------------------------------------------------------- Coding Agents

/**
 * The levels of Sonnet and Opus in Claude Code. Checked on 29 December 2026 against
 * https://code.claude.com/docs/en/model-config. `ultracode` is not a level: it starts workflows with many agents, and the
 * page of bare mode, which each Run with an API key uses, does not have workflows.
 */
const CLAUDE_LEVELS: EffortLevels = { low: "low", medium: "medium", high: "high", extra: "xhigh", max: "max" };

/**
 * The Models with Fast in Codex. A Run without a Model ID uses the default of the CLI, which Duck Bot does not know.
 * Checked on 29 December 2026 against https://learn.chatgpt.com/docs/pricing and https://learn.chatgpt.com/docs/config-file/config-reference
 */
const CODEX_FAST = keys(
  "openai",
  "gpt-6-astra gpt-6-luna gpt-6-sol gpt-6.1-sol gpt-6.1-terra gpt-6.2-astra gpt-6.2-sol gpt-6.3-astra",
);

/** What the User can select for the Model of a Coding Agent. */
export interface AgentOptions {
  efforts: Effort[];
  /** The lower level that gives the same result. */
  sameAs: (effort: Effort) => Effort | null;
  /** The level that a Run uses for a saved one: the Model can change after the level. */
  levelFor: (effort: Effort) => Effort | null;
  fast: boolean;
}

/**
 * The levels of a Codex Model. Codex has `xhigh` for each Model, except the ones that the snapshot knows without it.
 * `Max` is `xhigh` when the Model has no `max`, or when the snapshot does not know the Model.
 */
function codexLevels(model: string | undefined): EffortLevels {
  const known = model ? modelCapabilities({ vendor: "openai", model }) : null;
  const levels: EffortLevels = { low: "low", medium: "medium", high: "high" };
  if (known && !known.extra) return levels;
  return { ...levels, extra: "xhigh", max: known?.effort?.max === "max" ? "max" : "xhigh" };
}

const claudeLevels = (model: ClaudeOptions["model"]) => (model === "haiku" ? {} : CLAUDE_LEVELS);
const agentOptions = (levels: EffortLevels, fast: boolean): AgentOptions => ({
  efforts: selectable(levels),
  sameAs: (effort) => sameLevel(levels, effort),
  levelFor: (effort) => nearest(selectable(levels), effort),
  fast,
});

export const claudeCapabilities = (model: ClaudeOptions["model"]) => agentOptions(claudeLevels(model), false);
export const codexCapabilities = (model: string | undefined) =>
  agentOptions(codexLevels(model), model !== undefined && CODEX_FAST.includes(`openai/${model.toLowerCase()}`));

/** The values for the command of a Coding Agent. An absent value is not in the command. */
export interface AgentCommand {
  model?: string | undefined;
  effort?: VendorEffortValue | undefined;
  speed?: "fast" | undefined;
}

const agentValue = (levels: EffortLevels, saved: ClaudeOptions | CodexOptions) => {
  const effort = effortOf(saved);
  const level = effort && nearest(selectable(levels), effort);
  return level ? levels[level] : undefined;
};

export const claudeCommand = (saved: ClaudeOptions): AgentCommand => ({
  model: saved.model,
  effort: agentValue(claudeLevels(saved.model), saved),
});

export const codexCommand = (saved: CodexOptions): AgentCommand => ({
  model: saved.model,
  effort: agentValue(codexLevels(saved.model), saved),
  speed: saved.speed && codexCapabilities(saved.model).fast ? "fast" : undefined,
});
