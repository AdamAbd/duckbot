import { z } from "zod";

import { CodingAgent } from "./vendor-policy";

export const ModelSlot = z.enum(["main", "background", "backup"]);
export type ModelSlot = z.infer<typeof ModelSlot>;

export const MODEL_SLOT_LABELS: Record<ModelSlot, string> = {
  main: "Main Model",
  background: "Background Model",
  backup: "Backup Model",
};

export const Effort = z.enum(["low", "medium", "high", "extra", "max"]);
export type Effort = z.infer<typeof Effort>;

export const EFFORT_LABELS: Record<Effort, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  extra: "Extra",
  max: "Max",
};

/**
 * How a Model Slot saves its Effort and speed. An older app or server refuses an unknown value of `effort`, but it
 * ignores an unknown field. So a new level is in `exactEffort`, beside `effort: "high"`, and an older version uses High.
 * An unknown value from a newer version counts as absent. Read the level with `effortOf`, and never from `effort`.
 */
const later = <T extends z.ZodType>(value: T) => value.optional().catch(undefined);
/** Absent: `Standard`. Fast can cost more. */
const speed = later(z.literal("fast"));
const SavedEffort = Effort.exclude(["extra"]);
/** A Coding Agent had three levels before `exactEffort`. */
const agentEffort = {
  effort: z.enum(["low", "medium", "high"]).optional(),
  exactEffort: later(z.enum(["extra", "max"])),
};

/** The Effort level that the User selected. An older app that changes `effort` can leave no `exactEffort` behind. */
export function effortOf<T extends { effort?: Effort | undefined; exactEffort?: Effort | undefined }>(
  saved: T,
): Effort | T["effort"] {
  return saved.effort === "high" ? (saved.exactEffort ?? "high") : saved.effort;
}

/** The fields that save a level in a Model Slot. */
export const slotEffort = (effort: Effort): Pick<SlotAssignment, "effort" | "exactEffort"> =>
  effort === "extra" ? { effort: "high", exactEffort: "extra" } : { effort, exactEffort: undefined };

/** The fields that save a level of a Coding Agent. */
export const codingAgentEffort = (effort: Effort | undefined): Pick<CodexOptions, "effort" | "exactEffort"> =>
  effort === "extra" || effort === "max" ? { effort: "high", exactEffort: effort } : { effort, exactEffort: undefined };

/** Model vendors. `openai-compatible` covers any vendor reached through an OpenAI-shaped base URL. */
export const ModelVendor = z.enum([
  "openai",
  "anthropic",
  "google",
  "openrouter",
  "workers-ai",
  "vercel-ai-gateway",
  "openai-compatible",
  "elevenlabs",
]);
export type ModelVendor = z.infer<typeof ModelVendor>;

/**
 * The query parameter of an app that knows each vendor of this version. An earlier app refuses a full list that has a
 * vendor that it does not know, so the server leaves out the entries of `LATER_VENDORS` when the parameter is absent.
 */
export const KNOWS_VENDORS = { name: "vendors", value: "2" } as const;
export const LATER_VENDORS: readonly string[] = ["elevenlabs"];

/** The vendors that have speech Models only. They are never in a list for the Main Model. */
export const SPEECH_ONLY_VENDORS: readonly ModelVendor[] = ["elevenlabs"];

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

/** The Models that the User marked with a star, for the whole account. The picker shows them first. */
export const ModelFavorites = z.array(ModelRef);
export type ModelFavorites = z.infer<typeof ModelFavorites>;
export const MAX_MODEL_FAVORITES = 200;

/** One star on or off. The server changes only this Model, so two Surfaces cannot overwrite each other. */
export const SetModelFavoriteInput = z.object({ model: ModelRef, favorite: z.boolean() });
export type SetModelFavoriteInput = z.infer<typeof SetModelFavoriteInput>;

export const isFavorite = (saved: ModelFavorites, model: ModelRef) =>
  saved.some((m) => modelKey(m) === modelKey(model));

/** The favorites after one star changes. A new favorite is last. */
export function withFavorite(saved: ModelFavorites, { model, favorite }: SetModelFavoriteInput): ModelFavorites {
  if (isFavorite(saved, model) === favorite) return saved;
  return favorite ? [...saved, model] : saved.filter((m) => modelKey(m) !== modelKey(model));
}

export const SlotAssignment = z.object({
  model: ModelRef,
  effort: SavedEffort.default("medium"),
  exactEffort: later(z.literal("extra")),
  speed,
});
export type SlotAssignment = z.infer<typeof SlotAssignment>;

/** Global defaults. `main` is mandatory once a Model BYOK Key exists; others fall back to `main`. */
export const ClaudeOptions = z.object({
  /** Applies only to direct chat on a paired Desktop. Existing choices keep BYOK. */
  desktopAuth: z.enum(["local_login", "api_key"]).optional(),
  model: z.enum(["sonnet", "opus", "haiku"]),
  ...agentEffort,
});
export type ClaudeOptions = z.infer<typeof ClaudeOptions>;
export const CodexOptions = z.object({
  model: z
    .string()
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/)
    .optional(),
  ...agentEffort,
  speed,
});
export type CodexOptions = z.infer<typeof CodexOptions>;

/**
 * Optional Models for one type of work (M37). The name of a slot is also the `ModelType` of its Models. A slot
 * comes here only when its function ships, because Settings shows each slot of this list.
 */
export const AdvancedSlot = z.enum(["decision", "image", "speech", "transcription", "realtime"]);
export type AdvancedSlot = z.infer<typeof AdvancedSlot>;

export const ADVANCED_SLOT_LABELS: Record<AdvancedSlot, string> = {
  decision: "Decision Model",
  image: "Image Model",
  speech: "Speech Model",
  transcription: "Transcription Model",
  realtime: "Realtime Model",
};

/**
 * Slots whose Model did not pass its test yet, so Settings does not offer them. The `decision` slot comes off this list
 * when the live comparison passes (docs/roadmap/phase-3-models.md "Rules for the Decision Model").
 */
export const UNPROVEN_SLOTS: readonly AdvancedSlot[] = ["decision"];

/** The vendors that Duck Bot can call for each slot. */
export const ADVANCED_SLOT_VENDORS: Record<AdvancedSlot, readonly ModelVendor[]> = {
  decision: ["openrouter"],
  image: ["openai", "google", "openrouter", "workers-ai", "vercel-ai-gateway"],
  speech: ["openai", "elevenlabs", "workers-ai", "vercel-ai-gateway"],
  realtime: ["openai"],
  transcription: ["openai", "workers-ai", "vercel-ai-gateway"],
};

/**
 * The vendors that a picker offers for a new choice. OpenAI stops its Speech Models (`modelStop()`), so only a saved
 * choice still uses them.
 */
export const OFFERED_SLOT_VENDORS: Record<AdvancedSlot, readonly ModelVendor[]> = {
  ...ADVANCED_SLOT_VENDORS,
  speech: ["elevenlabs", "workers-ai", "vercel-ai-gateway"],
};

/** Each Workers AI Model has its own input and output schema. Only these adapters exist. */
const WORKERS_MEDIA: Partial<Record<AdvancedSlot, string>> = {
  image: "@cf/black-forest-labs/flux-1-schnell",
  speech: "@cf/deepgram/aura-2-en",
  transcription: "@cf/openai/whisper-large-v3-turbo",
};

/** Vercel serves GPT Image through Images and Gemini through Chat Completions. */
export const VERCEL_CHAT_IMAGE = "google/gemini-3.1-flash-image-preview";
const VERCEL_MEDIA = new Map<string, AdvancedSlot>([
  ["openai/gpt-image-2", "image"],
  [VERCEL_CHAT_IMAGE, "image"],
  ["deepgram/aura-2", "speech"],
  ["openai/gpt-transcribe", "transcription"],
]);

/** An ID from a saved list can lack the type from discovery. */
export function mediaModelType(ref: ModelRef): AdvancedSlot | undefined {
  if (ref.vendor === "vercel-ai-gateway") return VERCEL_MEDIA.get(ref.model);
  if (ref.vendor !== "workers-ai") return undefined;
  const id = canonicalModelId(ref.vendor, ref.model);
  return AdvancedSlot.options.find((slot) => WORKERS_MEDIA[slot] === id);
}

/** Use the same check in the picker, on save and before a paid request. */
export function supportsAdvancedModel(slot: AdvancedSlot, ref: ModelRef): boolean {
  if (slot === "realtime")
    return (
      ref.vendor === "openai" &&
      [
        "gpt-realtime",
        "gpt-realtime-mini",
        "gpt-realtime-1.5",
        "gpt-realtime-2",
        "gpt-realtime-2.1",
        "gpt-realtime-2.1-mini",
      ].includes(ref.model)
    );
  if (!ADVANCED_SLOT_VENDORS[slot].includes(ref.vendor)) return false;
  if (ref.vendor === "workers-ai" || ref.vendor === "vercel-ai-gateway") return mediaModelType(ref) === slot;
  return true;
}

export const isAdvancedSlot = (slot: string | undefined): slot is AdvancedSlot => AdvancedSlot.safeParse(slot).success;

/** The ID of a voice at its vendor: a name at OpenAI, and a random ID at ElevenLabs. */
export const VoiceId = z.string().regex(/^[\w-]{1,100}$/);

/**
 * One quality or shape of an Image Model, as its vendor writes it: `high`, `2K`, `16:9`. The list of a vendor changes,
 * so the saved value is not an enum: an option that Duck Bot does not know must not break the settings.
 */
export const PictureOption = z.string().regex(/^[\w.:-]{1,40}$/);

/**
 * An Advanced Model has no Effort. `voice` is for the Speech or Realtime Model. Absent: the first voice of the Model. `quality` and
 * `shape` are for the Image Model. Absent: the vendor selects.
 */
export const AdvancedAssignment = z.object({
  model: ModelRef,
  voice: VoiceId.optional(),
  quality: PictureOption.optional(),
  shape: PictureOption.optional(),
});
export type AdvancedAssignment = z.infer<typeof AdvancedAssignment>;

/** One optional entry for each slot of `AdvancedSlot`. A new slot needs no other change of the saved data. */
const eachAdvancedSlot = <T extends z.ZodType>(entry: T) =>
  z.object(
    Object.fromEntries(AdvancedSlot.options.map((slot) => [slot, entry.optional()])) as Record<
      AdvancedSlot,
      z.ZodOptional<T>
    >,
  );

/**
 * Absent and `null` both mean that the slot has no Model. In a request, `null` removes the saved Model, and an
 * absent slot does not change: an older app does not know it.
 */
export const AdvancedModels = eachAdvancedSlot(AdvancedAssignment.nullable());
export type AdvancedModels = z.infer<typeof AdvancedModels>;

/** The slots that the User sees. A Model that the User saved before keeps its slot, so that the User can change it. */
export const shownSlots = (...saved: (AdvancedModels | undefined)[]): AdvancedSlot[] =>
  AdvancedSlot.options.filter((slot) => !UNPROVEN_SLOTS.includes(slot) || saved.some((models) => models?.[slot]));

/** Changes to the own Advanced Models of one Bot: `default` removes the own choice, and an absent slot does not change. */
export const AdvancedChanges = eachAdvancedSlot(z.union([z.literal("default"), AdvancedAssignment.nullable()]));
export type AdvancedChanges = z.infer<typeof AdvancedChanges>;

/** The own Advanced Models of a Bot after a request. */
export function withAdvancedChanges(saved: AdvancedModels = {}, changes: AdvancedChanges = {}): AdvancedModels {
  const next = { ...saved };
  for (const slot of AdvancedSlot.options) {
    const own = changes[slot];
    if (own === "default") delete next[slot];
    else if (own !== undefined) next[slot] = own;
  }
  return next;
}

const interactive = {
  codex: CodexOptions.optional(),
  agent: CodingAgent.optional(),
  /**
   * The ID of the Desktop or cloud Computer that runs `agent`. Absent: `Runs on` in the Bot Panel, as before M36. In a
   * request, an absent computer does not change the saved one (`withSavedComputer`): an older app does not know it.
   */
  agentComputer: z.string().min(1).max(100).optional(),
  claude: ClaudeOptions.optional(),
};
export const ModelSlots = z.object({
  ...interactive,
  main: SlotAssignment.nullable(),
  background: SlotAssignment.nullable(),
  backup: SlotAssignment.nullable(),
  advanced: AdvancedModels.optional(),
});
export type ModelSlots = z.infer<typeof ModelSlots>;

/** Per-Bot overrides (`/chat/<bot>?panel=profile&view=models`). `undefined` = use the global default. */
export const BrainOverrides = z.object({
  /** Interactive chat only. Keep the BYOK slots for unattended work and failover. */
  ...interactive,
  main: SlotAssignment.optional(),
  background: SlotAssignment.optional(),
  backup: SlotAssignment.optional(),
  /** An absent slot uses the global choice, and `null` means that this Bot uses no Model. */
  advanced: AdvancedModels.optional(),
});
export type BrainOverrides = z.infer<typeof BrainOverrides>;

/** Replaces the own Models of a Bot, but only the Advanced Models that it has: an older app does not know them. */
export const SetBotBrainInput = BrainOverrides.extend({ advanced: AdvancedChanges.optional() });
export type SetBotBrainInput = z.infer<typeof SetBotBrainInput>;

export function agentNeedsDesktop(agent: CodingAgent) {
  return agent === "agy" || agent === "opencode";
}

export function usesGlobalMain(brain: BrainOverrides) {
  return !brain.agent && !brain.main;
}

export type AgentChoice = Pick<BrainOverrides, "agent" | "agentComputer">;

/**
 * The slots of a request, with the computer that the User selected before. An older app does not send it, so the
 * saved one stays, also with a different Coding Agent: only the User moves the work to another computer. A slot
 * without a Coding Agent has no computer, and Antigravity does not keep a cloud Computer, because it needs a Desktop.
 */
export function withSavedComputer<T extends AgentChoice>(next: T, saved: AgentChoice): T {
  const { agentComputer, ...rest } = next;
  const kept =
    next.agent && agentNeedsDesktop(next.agent) && !saved.agentComputer?.startsWith("dsk_")
      ? undefined
      : saved.agentComputer;
  const computer = next.agent && (agentComputer ?? (saved.agent && kept));
  return (computer ? { ...rest, agentComputer: computer } : rest) as T;
}

export function interactiveBrain(global: ModelSlots, bot: BrainOverrides) {
  const source = usesGlobalMain(bot) ? global : bot;
  return {
    codex: source.agent === "codex" ? source.codex : undefined,
    agent: source.agent,
    agentComputer: source.agent && source.agentComputer,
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

/** Each Model that a global slot uses, also the Advanced Models. */
export const usedModels = (slots: ModelSlots): ModelRef[] =>
  [slots.main, slots.background, slots.backup, ...Object.values(slots.advanced ?? {})].flatMap((s) =>
    s ? [s.model] : [],
  );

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
 * Merge global Model Slots with per-Bot overrides. `background` falls back to `main`, at Standard speed: Fast can cost
 * more, nobody waits for background work, and the card of an empty Background Model shows no speed.
 * Throws `MissingModelKeyError` when no Main Model exists: there is no free fallback (ADR 0007).
 */
export function resolveBrain(global: ModelSlots, overrides: BrainOverrides = {}): ResolvedBrain {
  const main = overrides.main ?? global.main;
  if (!main) throw new MissingModelKeyError();
  return {
    main,
    background: overrides.background ?? global.background ?? { ...main, speed: undefined },
    backup: overrides.backup ?? global.backup ?? null,
  };
}

/** The Advanced Model that a Bot uses: its own choice, or the global one. `null`: no Model. */
export function resolveAdvancedModel(
  global: ModelSlots,
  overrides: BrainOverrides,
  slot: AdvancedSlot,
): AdvancedAssignment | null {
  const own = overrides.advanced?.[slot];
  return (own === undefined ? global.advanced?.[slot] : own) ?? null;
}

/** Select the slot assignment a work turn uses. Background work (titles, Heartbeat, Dreaming) uses `background`. */
export function slotFor(brain: ResolvedBrain, slot: ModelSlot): SlotAssignment {
  if (slot === "backup") return brain.backup ?? brain.main;
  return brain[slot];
}
