import { z } from "zod";

import { CodingAgent } from "./vendor-policy";

export const ModelSlot = z.enum(["main", "background", "backup"]);
export type ModelSlot = z.infer<typeof ModelSlot>;

export const MODEL_SLOT_LABELS: Record<ModelSlot, string> = {
  main: "Main Model",
  background: "Background Model",
  backup: "Backup Model",
};

export const Effort = z.enum(["low", "medium", "high", "max"]);
export type Effort = z.infer<typeof Effort>;

export const EFFORT_LABELS: Record<Effort, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  max: "Max",
};

/** Model vendors. `openai-compatible` covers any vendor reached through an OpenAI-shaped base URL. */
export const ModelVendor = z.enum([
  "openai",
  "anthropic",
  "google",
  "openrouter",
  "workers-ai",
  "vercel-ai-gateway",
  "openai-compatible",
]);
export type ModelVendor = z.infer<typeof ModelVendor>;

export const ACCOUNT_ID_ERROR = "Enter the 32-character account ID.";
export const CloudflareAccountId = z.string().regex(/^[a-f0-9]{32}$/, ACCOUNT_ID_ERROR);
export function workersAIBaseURL(accountId: string) {
  return `https://api.cloudflare.com/client/v4/accounts/${CloudflareAccountId.parse(accountId)}/ai/v1`;
}

/** Accept display names and Workers AI catalog paths from existing settings. */
export function canonicalModelId(vendor: ModelVendor, value: string) {
  const id = value.trim();
  if (vendor === "openai" && /^gpt[ -]?6[ -]?luna$/i.test(id)) return "gpt-6-luna";
  if (vendor === "workers-ai" && /^[\w.-]+\/[\w.-]+$/.test(id)) return "@cf/" + id;
  return id;
}

export const ModelRef = z.object({
  vendor: ModelVendor,
  model: z.string().min(1).max(200),
});
export type ModelRef = z.infer<typeof ModelRef>;

export const SlotAssignment = z.object({
  model: ModelRef,
  effort: Effort.default("medium"),
});
export type SlotAssignment = z.infer<typeof SlotAssignment>;

/** Global defaults. `main` is mandatory once a Model BYOK Key exists; others fall back to `main`. */
export const ClaudeOptions = z.object({
  /** Applies only to direct chat on a paired Desktop. Existing choices keep BYOK. */
  desktopAuth: z.enum(["local_login", "api_key"]).optional(),
  model: z.enum(["sonnet", "opus", "haiku"]),
  effort: z.enum(["low", "medium", "high"]).optional(),
});
export type ClaudeOptions = z.infer<typeof ClaudeOptions>;
export const CodexOptions = z.object({
  model: z
    .string()
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/)
    .optional(),
  effort: z.enum(["low", "medium", "high"]).optional(),
});
export type CodexOptions = z.infer<typeof CodexOptions>;
const interactive = { codex: CodexOptions.optional(), agent: CodingAgent.optional(), claude: ClaudeOptions.optional() };
export const ModelSlots = z.object({
  ...interactive,
  main: SlotAssignment.nullable(),
  background: SlotAssignment.nullable(),
  backup: SlotAssignment.nullable(),
});
export type ModelSlots = z.infer<typeof ModelSlots>;

/** Per-Bot overrides (`/chat/<bot>?panel=profile&view=models`). `undefined` = use the global default. */
export const BrainOverrides = z.object({
  /** Interactive chat only. Keep the BYOK slots for unattended work and failover. */
  ...interactive,
  main: SlotAssignment.optional(),
  background: SlotAssignment.optional(),
  backup: SlotAssignment.optional(),
});
export type BrainOverrides = z.infer<typeof BrainOverrides>;

export function interactiveBrain(global: ModelSlots, bot: BrainOverrides) {
  const source = bot.agent || bot.main ? bot : global;
  return {
    codex: source.agent === "codex" ? source.codex : undefined,
    agent: source.agent,
    claude: source.agent === "claude-code" ? source.claude : undefined,
  };
}

/**
 * The Model that answers a turn in place of the one that the User selected: after a failed call, or
 * because the Coding Agent is not available. The server saves it as JSON in the `output` of a
 * `failover` or `notice` step.
 */
export const StandInModel = z.object({
  slot: ModelSlot,
  /** A `ModelVendor`, or `echo` for the test Model. */
  vendor: z.string(),
  model: z.string(),
  /** The selected choice: `modelKey()` of a Model, or a Coding Agent. */
  instead: z.string(),
});
export type StandInModel = z.infer<typeof StandInModel>;

export function modelKey(ref: { vendor: string; model: string }): string {
  return `${ref.vendor}/${ref.model}`;
}

/** The newest `StandInModel` in the steps of one turn, or null when the selected Model answers. */
export function standInModel(steps: readonly { kind: string; output: string | null }[]): StandInModel | null {
  for (const step of [...steps].reverse()) {
    if ((step.kind !== "failover" && step.kind !== "notice") || !step.output?.startsWith("{")) continue;
    try {
      const parsed = StandInModel.safeParse(JSON.parse(step.output));
      if (parsed.success) return parsed.data;
    } catch {
      // Not a record of a Model.
    }
  }
  return null;
}

export const EMPTY_MODEL_SLOTS: ModelSlots = { main: null, background: null, backup: null };

export interface ResolvedBrain {
  main: SlotAssignment;
  background: SlotAssignment;
  backup: SlotAssignment | null;
}

export class MissingModelKeyError extends Error {
  constructor() {
    super("This Bot has no Main Model. Save a Model BYOK Key first.");
    this.name = "MissingModelKeyError";
  }
}

/**
 * Merge global Model Slots with per-Bot overrides. `background` falls back to `main`.
 * Throws `MissingModelKeyError` when no Main Model exists: there is no free fallback (ADR 0007).
 */
export function resolveBrain(global: ModelSlots, overrides: BrainOverrides = {}): ResolvedBrain {
  const main = overrides.main ?? global.main;
  if (!main) throw new MissingModelKeyError();
  return {
    main,
    background: overrides.background ?? global.background ?? main,
    backup: overrides.backup ?? global.backup ?? null,
  };
}

/** Select the slot assignment a work turn uses. Background work (titles, Heartbeat, Dreaming) uses `background`. */
export function slotFor(brain: ResolvedBrain, slot: ModelSlot): SlotAssignment {
  if (slot === "backup") return brain.backup ?? brain.main;
  return brain[slot];
}

// ---------------------------------------------------------------------------------------------
// Effort mapping per vendor (monorepo.md, harness.md "Model Slots and Effort")
// ---------------------------------------------------------------------------------------------

/** Vendor-supported effort values. Order is lowest to highest. */
export const VENDOR_EFFORT_VALUES = {
  "claude-code": ["low", "medium", "high", "xhigh", "max"],
  codex: ["minimal", "low", "medium", "high", "xhigh"],
  openai: ["minimal", "low", "medium", "high"],
  anthropic: ["low", "medium", "high", "max"],
} as const;

export type EffortTarget = keyof typeof VENDOR_EFFORT_VALUES;
export type VendorEffort<T extends EffortTarget> = (typeof VENDOR_EFFORT_VALUES)[T][number];

const EFFORT_MAP: { [T in EffortTarget]: Record<Effort, VendorEffort<T>> } = {
  // Claude Code: `xhigh` is not reachable from the 4 Duck Bot levels; Max maps to `max`.
  "claude-code": { low: "low", medium: "medium", high: "high", max: "max" },
  // Codex: `minimal` is never chosen automatically; Max maps to `xhigh`.
  codex: { low: "low", medium: "medium", high: "high", max: "xhigh" },
  // OpenAI reasoning models top out at `high`.
  openai: { low: "low", medium: "medium", high: "high", max: "high" },
  anthropic: { low: "low", medium: "medium", high: "high", max: "max" },
};

export function mapEffort<T extends EffortTarget>(target: T, effort: Effort): VendorEffort<T> {
  return EFFORT_MAP[target][effort];
}

const NO_EFFORT = /(?:^|[-/])(?:chat|search|audio|image|live|tts|realtime)(?:[-.:]|$)/i;

/** OpenAI, Gemini, and Claude Models that take an Effort level. `id` has no vendor prefix. */
const EFFORT_MODELS = {
  openai: /^(?:o[1-9]|gpt-(?:[5-9]|\d{2,}))(?:[.:-]|$)/i,
  google: /^gemini-(?:2\.5|[3-9]|\d{2,})(?:[.:-]|$)/i,
  // Claude 4.5 and later, as `claude-sonnet-4-5` and as `claude-sonnet-4.5`.
  anthropic: /^claude-(?:[a-z]+-)?(?:4[.-][5-9]|(?:[5-9]|[1-9]\d))(?:[.:-]|$)/i,
} as const;

/**
 * The Effort level for one Model, or `null` when the Model takes no Effort: then the request must
 * not contain the field, because a vendor can reject it. OpenRouter and Vercel AI Gateway Model
 * IDs start with the original vendor (`anthropic/claude-sonnet-5.5`).
 *
 * Only the Anthropic API documents `max` for its Models. Other routes stop at `high`.
 */
export function effortForModel(ref: ModelRef, effort: Effort): Effort | null {
  const model = canonicalModelId(ref.vendor, ref.model).replace(/^models\//, "");
  if (NO_EFFORT.test(model)) return null;
  let family: string = ref.vendor;
  let id = model;
  if (ref.vendor === "openrouter" || ref.vendor === "vercel-ai-gateway") {
    const slash = model.indexOf("/");
    family = model.slice(0, Math.max(slash, 0));
    id = model.slice(slash + 1);
  }
  if (family !== "openai" && family !== "google" && family !== "anthropic") return null;
  if (!EFFORT_MODELS[family].test(id)) return null;
  return effort === "max" && ref.vendor !== "anthropic" ? "high" : effort;
}

export function supportsEffort(ref: ModelRef): boolean {
  return effortForModel(ref, "medium") !== null;
}
