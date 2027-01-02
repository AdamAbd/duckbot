import type {
  McpServerInfo,
  ModelVendor,
  ProviderProblemCode,
  SecretKind,
  SecretMetadata,
  VendorEntry,
} from "@duckbot/domain";
import {
  AppCategory,
  entryProvider,
  isVisibleModelType,
  modelStop,
  modelType,
  VENDOR_LABELS,
  type ModelCatalog,
  type ModelRef,
} from "@duckbot/domain";
import type { AppLogoName } from "@duckbot/ui";

/**
 * Client-side display data for Settings. The API returns ids; people see these names.
 * Model ids stay internal: a model without a known label shows its last path part.
 */

/**
 * Starter models per vendor, used when a vendor is added (the API needs the list). A test refuses a Model that stops in
 * the next 90 days. Each Model was in the list of its vendor on 29 December 2026:
 * - https://platform.claude.com/docs/en/about-claude/model-deprecations
 * - https://developers.openai.com/api/docs/models
 * - https://ai.google.dev/gemini-api/docs/models
 * - https://openrouter.ai/api/v1/models
 * - https://developers.cloudflare.com/workers-ai/models/
 * - https://ai-gateway.vercel.sh/v1/models
 * - https://elevenlabs.io/docs/overview/models
 */
export const VENDOR_STARTER_MODELS: Record<ModelVendor, string[]> = {
  anthropic: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"],
  openai: ["gpt-5.5", "gpt-6-luna"],
  google: ["gemini-4-carbon", "gemini-3.8-flash"],
  openrouter: ["meta-llama/llama-4-maverick", "meta-llama/llama-4-scout", "meta-llama/llama-3.3-70b-instruct"],
  "workers-ai": ["@cf/meta/llama-3.3-70b-instruct-fp8-fast", "@cf/openai/gpt-oss-120b"],
  "vercel-ai-gateway": ["openai/gpt-6-luna", "anthropic/claude-sonnet-5.5"],
  "openai-compatible": [],
  elevenlabs: ["eleven_v4", "eleven_v4_turbo", "eleven_multilingual_v2", "eleven_flash_v2_5"],
};

export const SUGGESTED_MODELS: Partial<Record<ModelVendor, string[]>> = {
  openai: ["gpt-6-luna", "gpt-6.2-sol", "gpt-6.1-terra", "gpt-5.5", "gpt-5.4"],
  "workers-ai": ["@cf/deepseek-ai/deepseek-v4.1-flash-1214", ...VENDOR_STARTER_MODELS["workers-ai"]],
};
/** The Models of a list that do not stop in the next 90 days. The remote catalog can have a newer date than this app. */
export const lastingModels = (vendor: ModelVendor, ids: readonly string[], catalog: ModelCatalog, now = new Date()) =>
  ids.filter((model) => !modelStop({ vendor, model }, now, catalog)?.soon);

/** A Model that a vendor stopped keeps its name here: a saved Model Slot can have it. */
const MODEL_LABELS: Record<string, { label: string; note?: string }> = {
  "claude-opus-5-5": { label: "Opus 5.5", note: "Best for hard work" },
  "claude-sonnet-5-5": { label: "Sonnet 5.5", note: "Good for most tasks" },
  "claude-opus-5-6": { label: "Opus 5.6" },
  "claude-sonnet-5-6": { label: "Sonnet 5.6" },
  "claude-haiku-5-5": { label: "Haiku 5.5", note: "Fastest. Used for background work" },
  "claude-fable-5-2": { label: "Fable 5.2", note: "Long writing tasks" },
  "gpt-6-luna": { label: "GPT-6 Luna" },
  "gpt-6.2-sol": { label: "GPT-6.2 Sol" },
  "gpt-6.1-terra": { label: "GPT-6.1 Terra" },
  "gpt-5.6-sol": { label: "GPT-5.6 Sol" },
  "gpt-5.6-terra": { label: "GPT-5.6 Terra" },
  "gpt-image-2.6-sunburst": { label: "GPT Image 2.6 Sunburst" },
  "gpt-transcribe": { label: "GPT Transcribe" },
  "gpt-5-mini": { label: "GPT-5 mini" },
  "openai/gpt-image-2": { label: "GPT Image 2" },
  "google/gemini-3.1-flash-image-preview": { label: "Gemini 3.1 Flash Image Preview" },
  "deepgram/aura-2": { label: "Aura-2" },
  "openai/gpt-transcribe": { label: "GPT Transcribe" },
  "@cf/black-forest-labs/flux-1-schnell": { label: "FLUX.1 Schnell" },
  "@cf/deepgram/aura-2-en": { label: "Aura-2 EN" },
  "@cf/openai/whisper-large-v3-turbo": { label: "Whisper Large V3 Turbo" },
  "@cf/deepseek-ai/deepseek-v4.1-flash-1017": { label: "DeepSeek V4.1 Flash 1017" },
  "@cf/deepseek-ai/deepseek-v4.1-flash-1214": { label: "DeepSeek V4.1 Flash 1214" },
  "gpt-5.5": { label: "GPT-5.5" },
  "gpt-5.5-mini": { label: "GPT-5.5 mini" },
  "gemini-4-carbon": { label: "Gemini 4 Carbon" },
  "gemini-3.8-flash": { label: "Gemini 3.8 Flash" },
  "gemini-3.5-flash-lite": { label: "Gemini 3.5 Flash-Lite" },
  "gemini-3-pro": { label: "Gemini 3 Pro" },
  "gemini-3-flash": { label: "Gemini 3 Flash" },
  "meta-llama/llama-4-maverick": { label: "Llama 4 Maverick", note: "Meta" },
  "meta-llama/llama-4-scout": { label: "Llama 4 Scout", note: "Meta" },
  "meta-llama/llama-3.3-70b-instruct": { label: "Llama 3.3 70B", note: "Meta" },
  "typesafe/jev-1.16": { label: "Jev 1.16" },
  "typesafe/jev-1.13": { label: "Jev 1.13" },
  "gpt-realtime": { label: "GPT Realtime" },
  "gpt-realtime-mini": { label: "GPT Realtime mini" },
  "gpt-realtime-1.5": { label: "GPT Realtime 1.5" },
  "gpt-realtime-2": { label: "GPT Realtime 2" },
  "gpt-realtime-2.1": { label: "GPT Realtime 2.1" },
  "gpt-realtime-2.1-mini": { label: "GPT Realtime 2.1 mini" },
  "gpt-4o-mini-tts": { label: "GPT-4o mini TTS" },
  eleven_v4: { label: "Eleven v4" },
  eleven_v4_turbo: { label: "Eleven v4 Turbo" },
  eleven_multilingual_v2: { label: "Multilingual v2" },
  eleven_flash_v2_5: { label: "Flash v2.5" },
  "duckbot-echo": { label: "Echo", note: "Test model" },
};

export function modelLabel(id: string): string {
  return MODEL_LABELS[id]?.label ?? id.split("/").pop() ?? id;
}

export function modelNote(id: string): string | undefined {
  return MODEL_LABELS[id]?.note;
}

/** The stop date of a Model and what to do, for Settings. `null`: no date. */
export function modelStopText(ref: ModelRef, catalog: ModelCatalog, now = new Date()) {
  const stop = modelStop(ref, now, catalog);
  if (!stop) return null;
  const { day, stopped, soon, use } = stop;
  // OpenAI has no other Speech Model for Read aloud.
  const voice = ref.vendor === "openai" && modelType(ref, catalog) === "speech";
  /** For example `Stops on 6 January 2027`. */
  const title = `${stopped ? "Stopped" : "Stops"} on ${day}`;
  const advice = use ? `Use ${modelLabel(use)}.` : voice ? "Choose ElevenLabs." : "Choose a different model.";
  return {
    day,
    stopped,
    title,
    advice,
    line: `${title}. ${advice}`,
    // The phone card has room for a three-letter month. Keep the full date in the picker.
    shortLine: `${stopped ? "Stopped" : "Stops"} ${day.replace(/([A-Za-z]{3})[a-z]+/, "$1")}. ${advice}`,
    /** Beside the name in a list. */
    note: stopped ? "Stopped" : soon ? "Stops soon" : null,
  };
}

/** The Models of a provider that the User can see, with their type. */
export const visibleModels = (v: Pick<VendorEntry, "vendor" | "models">, catalog: ModelCatalog) =>
  v.models.flatMap((m) => {
    const type = modelType({ vendor: v.vendor, model: m.id }, catalog, m.type);
    return isVisibleModelType(type, { vendor: v.vendor, model: m.id }) ? [{ ...m, type }] : [];
  });

export function vendorLabel(vendor: ModelVendor): string {
  return VENDOR_LABELS[vendor];
}

/** The name of a provider: the name that the User gave, or the name of the vendor. */
export function providerLabel(
  provider: string,
  vendors: readonly Pick<VendorEntry, "vendor" | "provider" | "label">[] = [],
): string {
  const entry = vendors.find((v) => entryProvider(v) === provider);
  // A custom provider can be gone, for example in Usage.
  return entry?.label ?? VENDOR_LABELS[provider as ModelVendor] ?? "Custom provider";
}

export const VENDOR_LOGOS: Partial<Record<ModelVendor, AppLogoName>> = {
  anthropic: "anthropic",
  openai: "openai",
  google: "gemini",
  openrouter: "openrouter",
  "workers-ai": "cloudflare",
  "vercel-ai-gateway": "vercel",
  elevenlabs: "elevenlabs",
};

/** Model-family marks for model rows and pickers (Figma: Claude starburst, not the Anthropic mark). */
export const MODEL_LOGOS: Partial<Record<ModelVendor, AppLogoName>> = {
  anthropic: "claude",
  openai: "openai",
  google: "gemini",
  openrouter: "openrouter",
  "workers-ai": "cloudflare",
  "vercel-ai-gateway": "vercel",
  elevenlabs: "elevenlabs",
};

/** The problem beside the name of a provider, and what repairs it. */
const PROBLEMS: Record<ProviderProblemCode | "key_missing", { label: string; help: string }> = {
  key_missing: { label: "Key missing", help: "Bots can't use these models without a key." },
  key_refused: { label: "Key not accepted", help: "The provider refused this key. Replace it." },
  limit_reached: { label: "Key limit reached", help: "Raise the limit at the provider, or use a different key." },
  no_access: { label: "Key has no access", help: "This key does not have permission. Use a different key." },
  unavailable: { label: "Not available", help: "The provider did not answer the last request." },
};

export function providerProblem(v: Pick<VendorEntry, "hasKey" | "problem">) {
  const code = v.hasKey ? v.problem?.code : "key_missing";
  return code ? { code, ...PROBLEMS[code] } : null;
}

/** Vendors offered by `Add provider` (H4), in Figma order. */
export const ADDABLE_VENDORS: ModelVendor[] = [
  "anthropic",
  "openai",
  "google",
  "openrouter",
  "workers-ai",
  "vercel-ai-gateway",
  "elevenlabs",
];

export const VENDOR_BLURBS: Record<ModelVendor, string> = {
  anthropic: "Anthropic models",
  openai: "GPT models",
  google: "Gemini models",
  openrouter: "Many labs with one key",
  "workers-ai": "Cloudflare account ID and API token",
  "vercel-ai-gateway": "Multiple providers with one gateway key",
  "openai-compatible": "Your own endpoint",
  elevenlabs: "Voices that read answers aloud",
};

// ------------------------------------------------------------------------ Apps

export { appLogo } from "@duckbot/ui";

const APP_CATEGORY_LABELS: Record<AppCategory, string> = {
  email: "Email",
  calendar: "Calendar",
  messages: "Messages",
  files: "Files",
  tasks: "Tasks",
  developer: "Developer",
  design: "Design",
  data: "Data",
};

const categoryItem = (id: AppCategory) => ({ id, label: APP_CATEGORY_LABELS[id] });

/** Categories of the App catalog (Figma G3). */
export const CATALOG_CATEGORIES = (["email", "files", "tasks", "developer", "design", "data"] as const).map(
  categoryItem,
);

/** Every category. Connected Apps show only the ones that the User has (Figma G25). */
export const APP_CATEGORIES = AppCategory.options.map(categoryItem);

// ----------------------------------------------------------------------- Vault

const KIND_LABELS: Record<SecretKind, string> = {
  "model-key": "Models",
  "composio-key": "Apps",
  "instabox-key": "Computers",
  infisical: "Vault",
  app: "Apps",
  tool: "Tools",
};

export function secretKindLabel(kind: SecretKind): string {
  return KIND_LABELS[kind];
}

/** `Anthropic key`, `Composio key`, or the Secret name for tool Secrets. */
export function secretLabel(secret: Pick<SecretMetadata, "name" | "kind" | "vendor" | "provider">): string {
  if (secret.provider) return `${secret.provider.name} key`;
  if (secret.kind === "model-key" && secret.vendor) return `${vendorLabel(secret.vendor)} key`;
  if (secret.kind === "composio-key") return "Composio key";
  if (secret.kind === "infisical") return "Infisical key";
  if (secret.kind === "instabox-key") return "Instabox key";
  return secret.name;
}

/** `used today`-style relative day. Uses the last change, the only date the API has. */
export function relativeDay(iso: string, now = new Date()): string {
  const then = new Date(iso);
  const day = (d: Date) => Math.floor((d.getTime() - d.getTimezoneOffset() * 60_000) / 86_400_000);
  const diff = day(now) - day(then);
  if (diff <= 0) return "today";
  if (diff === 1) return "yesterday";
  if (diff < 30) return `${diff} days ago`;
  return then.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** `Used today`, `Used 2 days ago`, or `Not used yet`. `on` is a date (`2026-12-28`) without a time. */
export function lastUse(on: string | null, now = new Date()): string {
  if (!on) return "Not used yet";
  const then = new Date(on);
  const today = Math.floor((now.getTime() - now.getTimezoneOffset() * 60_000) / 86_400_000);
  const days = today - then.getTime() / 86_400_000;
  if (days <= 0) return "Used today";
  if (days === 1) return "Used yesterday";
  if (days < 30) return `Used ${days} days ago`;
  const year = then.getUTCFullYear() === now.getFullYear() ? {} : { year: "numeric" as const };
  return `Used ${then.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC", ...year })}`;
}

/** Host of a URL (`https://mcp.linear.app/sse` → `mcp.linear.app`). No `URL` (partial on React Native). */
export function hostOf(url: string): string {
  return /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(url)?.[1] ?? url;
}

/** Why a custom MCP server gives no tools now, in a few words. `null`: it works. */
export function mcpServerProblem({ status, signedIn, limit }: McpServerInfo): string | null {
  if (status === "needs-sign-in") return signedIn ? "Sign in again" : "Needs a key";
  if (status === "error") return "Not working";
  return limit ? "Reached its limit" : null;
}
