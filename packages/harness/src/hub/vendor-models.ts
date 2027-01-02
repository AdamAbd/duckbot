import {
  canonicalModelId,
  isVisibleModelType,
  MODEL_CATALOG,
  modelType,
  OptionalReleaseDate,
  OptionalTokenLimit,
  providerOf,
  type ModelCatalog,
  type ModelSlots,
  type ModelType,
  type ModelVendor,
  type VendorEntry,
  usedModels,
} from "@duckbot/domain";
import { resolveModelEndpoint } from "../turn/model-router";

export class CatalogError extends Error {
  constructor(readonly status: number) {
    super("Model catalog unavailable");
  }
}
interface CatalogModel {
  id?: string;
  model_id?: string;
  can_do_text_to_speech?: boolean;
  name?: string;
  type?: string;
  task?: { name?: string };
  architecture?: { output_modalities?: string[] };
  modalities?: { output?: string[] };
  context_length?: unknown;
  created?: unknown;
  top_provider?: { max_completion_tokens?: unknown };
  context_window?: unknown;
  max_tokens?: unknown;
  released?: unknown;
  properties?: Array<{ property_id?: unknown; value?: unknown }>;
}

/** A Model of the live list. `type` and limit fields are absent when the vendor gives none. */
export interface ListedModel {
  id: string;
  type?: ModelType;
  contextWindow?: number;
  maxInput?: number;
  maxOutput?: number;
  released?: string;
}

const WORKERS_TASKS: Record<string, ModelType> = {
  "Text Generation": "chat",
  "Text-to-Image": "image",
  "Text-to-Speech": "speech",
  "Automatic Speech Recognition": "transcription",
};
const GATEWAY_TYPES: Record<string, ModelType> = {
  language: "chat",
  image: "image",
  speech: "speech",
  transcription: "transcription",
  evaluation: "decision",
  realtime: "realtime",
};
const OPENROUTER_OUTPUTS: Record<string, ModelType> = {
  text: "chat",
  image: "image",
  speech: "speech",
  transcription: "transcription",
  decisions: "decision",
};

/** The type that the vendor gives. OpenAI, Google, and Anthropic give none. */
function listedType(vendor: ModelVendor, m: CatalogModel): ModelType | undefined {
  if (vendor === "elevenlabs") return m.can_do_text_to_speech ? "speech" : "other";
  if (vendor === "workers-ai") return m.task?.name ? (WORKERS_TASKS[m.task.name] ?? "other") : undefined;
  if (vendor === "vercel-ai-gateway") {
    // The gateway lists a chat Model that makes pictures as a language Model.
    if (m.type === "language" && m.modalities?.output?.includes("image")) return "image";
    return GATEWAY_TYPES[m.type ?? ""] ?? "other";
  }
  // The first output is the main one: `image, text` makes pictures, and `text, image` is a router.
  const output = m.architecture?.output_modalities?.[0];
  return output ? (OPENROUTER_OUTPUTS[output] ?? "other") : undefined;
}

/** Parse a positive whole number or numeric string (Workers AI encodes `context_window` as a string). */
function parseLimit(value: unknown): number | undefined {
  const num = typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value.trim()) : value;
  return OptionalTokenLimit.parse(num);
}

/** Convert a Unix timestamp in seconds to a validated UTC `YYYY-MM-DD` date. */
function parseUnixDate(seconds: unknown): string | undefined {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) return undefined;
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return undefined;
  return OptionalReleaseDate.parse(date.toISOString().slice(0, 10));
}

/** Token limits and release date from the live list of a vendor, without extra requests. */
function listedMetadata(vendor: ModelVendor, m: CatalogModel): Omit<ListedModel, "id" | "type"> {
  if (vendor === "openrouter") {
    const contextWindow = parseLimit(m.context_length);
    const maxOutput = parseLimit(m.top_provider?.max_completion_tokens);
    const released = parseUnixDate(m.created);
    return {
      ...(contextWindow !== undefined ? { contextWindow } : {}),
      ...(maxOutput !== undefined ? { maxOutput } : {}),
      ...(released !== undefined ? { released } : {}),
    };
  }
  if (vendor === "vercel-ai-gateway") {
    const contextWindow = parseLimit(m.context_window);
    const maxOutput = parseLimit(m.max_tokens);
    // `released` is the model release date; `created` is when Vercel added the entry.
    const released = parseUnixDate(m.released);
    return {
      ...(contextWindow !== undefined ? { contextWindow } : {}),
      ...(maxOutput !== undefined ? { maxOutput } : {}),
      ...(released !== undefined ? { released } : {}),
    };
  }
  if (vendor === "workers-ai") {
    // Workers AI exposes `context_window` in `properties`; it gives no max output or vendor release date.
    const prop = m.properties?.find((p) => p.property_id === "context_window")?.value;
    const contextWindow = parseLimit(prop);
    return contextWindow !== undefined ? { contextWindow } : {};
  }
  return {};
}

function listUrls(vendor: ModelVendor, baseURL: string): string[] {
  if (vendor === "workers-ai") {
    const search = baseURL.replace(/\/v1$/, "/models/search");
    // One list for each task: one page has 100 Models at most.
    return Object.keys(WORKERS_TASKS).map((task) => `${search}?task=${encodeURIComponent(task)}&per_page=100`);
  }
  // This list has the same shape as the lists of the other vendors, and it takes the key as a bearer token.
  if (vendor === "google") return [`${baseURL}/v1beta/openai/models`];
  // Without this parameter, OpenRouter lists only Models that write text.
  const outputs = vendor === "openrouter" ? `?output_modalities=${Object.keys(OPENROUTER_OUTPUTS).join(",")}` : "";
  return [`${baseURL}/models${outputs}`];
}

/** Two providers show their list to everyone, so it does not test the key. */
export const catalogNeedsKey = (vendor: ModelVendor) => vendor !== "vercel-ai-gateway" && vendor !== "openrouter";

export async function discoverModels(
  vendor: Exclude<ModelVendor, "openai-compatible">,
  base: string | null,
  resolve: (url: string) => Promise<string>,
  request: typeof fetch = (url, init) => fetch(url, init),
  catalog: ModelCatalog = MODEL_CATALOG,
): Promise<ListedModel[]> {
  const { baseURL } = resolveModelEndpoint({}, { vendor, model: "catalog" }, base);
  const urls = listUrls(vendor, baseURL);
  const headers = new Headers({ accept: "application/json" });
  if (catalogNeedsKey(vendor)) {
    const key = await resolve(urls[0]!);
    if (vendor === "anthropic") {
      headers.set("x-api-key", key);
      headers.set("anthropic-version", "2023-06-01");
    } else if (vendor === "elevenlabs") headers.set("xi-api-key", key);
    else headers.set("authorization", "Bearer " + key);
  }
  const lists = await Promise.all(
    urls.map(async (url) => {
      const res = await request(url, { headers, redirect: "manual", signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new CatalogError(res.status);
      const body = (await res.json()) as CatalogModel[] | { data?: CatalogModel[]; result?: CatalogModel[] };
      if (Array.isArray(body)) return body;
      return (vendor === "workers-ai" ? body.result : body.data) ?? [];
    }),
  );
  const models = new Map<string, ListedModel>();
  for (const m of lists.flat()) {
    const id = vendor === "workers-ai" ? m.name : (m.id ?? m.model_id)?.replace(/^models\//, "");
    if (!id || id.length > 200 || /\s/.test(id)) continue;
    // These lists also have Models that Duck Bot cannot use, and they give no type.
    if (vendor === "openai" && !/^(gpt-|o\d|chatgpt-|whisper-|tts-|dall-e-)/.test(id)) continue;
    if (vendor === "google" && !/^(gem(ini|ma)|imagen|nano-banana)/.test(id)) continue;
    const type = listedType(vendor, m);
    const kind = modelType({ vendor, model: id }, catalog, type);
    if (!isVisibleModelType(kind, { vendor, model: id })) continue;
    const meta = listedMetadata(vendor, m);
    models.set(id, { id, ...(type ? { type } : {}), ...meta });
  }
  if (!models.size) throw new Error("No models found");
  return [...models.values()];
}

/**
 * A vendor's models plus the ones that the Model catalog suggests (on, at the end). A Model that
 * the User has, on or off, does not change. `notOffered` is not in the last live list of the vendor.
 */
export function withSuggestedModels(
  models: VendorEntry["models"],
  vendor: ModelVendor,
  suggested: string[],
  notOffered: string[],
): VendorEntry["models"] {
  const known = new Set([...models.map((m) => canonicalModelId(vendor, m.id)), ...notOffered]);
  return [...models, ...suggested.filter((id) => !known.has(id)).map((id) => ({ id, enabled: true }))];
}

/**
 * A vendor's models plus every Model a Model Slot uses from it (on, at the end). A vendor added by
 * onboarding or by its key started with no models, so its page said `0 models` (D10).
 */
export function withSlotModels(
  models: VendorEntry["models"],
  provider: string,
  slots: ModelSlots,
): VendorEntry["models"] {
  const out = [...models];
  for (const used of usedModels(slots)) {
    if (providerOf(used) === provider && !out.some((m) => m.id === used.model))
      out.push({ id: used.model, enabled: true });
  }
  return out;
}
