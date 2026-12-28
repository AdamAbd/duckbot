import { canonicalModelId, type ModelSlots, type ModelVendor, type VendorEntry } from "@duckbot/domain";
import { resolveModelEndpoint } from "../turn/model-router";

export class CatalogError extends Error {
  constructor(readonly status: number) {
    super("Model catalog unavailable");
  }
}
interface CatalogModel {
  id?: string;
  name?: string;
  type?: string;
  task?: { name?: string };
  architecture?: { output_modalities?: string[] };
}

/** Two providers show their list to everyone, so it does not test the key. */
export const catalogNeedsKey = (vendor: ModelVendor) => vendor !== "vercel-ai-gateway" && vendor !== "openrouter";

export async function discoverModels(
  vendor: Exclude<ModelVendor, "openai-compatible">,
  base: string | null,
  resolve: (url: string) => Promise<string>,
  request: typeof fetch = (url, init) => fetch(url, init),
) {
  const { baseURL } = resolveModelEndpoint({}, { vendor, model: "catalog" }, base);
  const url =
    vendor === "workers-ai"
      ? baseURL.replace(/\/v1$/, "/models/search?task=Text%20Generation&per_page=100")
      : baseURL + "/models";
  const headers = new Headers({ accept: "application/json" });
  if (catalogNeedsKey(vendor)) {
    const key = await resolve(url);
    if (vendor === "anthropic") {
      headers.set("x-api-key", key);
      headers.set("anthropic-version", "2023-06-01");
    } else headers.set("authorization", "Bearer " + key);
  }
  const res = await request(url, { headers, redirect: "manual", signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new CatalogError(res.status);
  const body = (await res.json()) as { data?: CatalogModel[]; result?: CatalogModel[] };
  const ids = new Set<string>();
  for (const m of (vendor === "workers-ai" ? body.result : body.data) ?? []) {
    const id = vendor === "workers-ai" ? m.name : m.id?.replace(/^models\//, "");
    if (!id || id.length > 200 || /\s/.test(id)) continue;
    if (vendor === "workers-ai" && m.task?.name && m.task.name !== "Text Generation") continue;
    if (vendor === "vercel-ai-gateway" && m.type !== "language") continue;
    if (m.architecture?.output_modalities && !m.architecture.output_modalities.includes("text")) continue;
    if (vendor === "openai" && !/^(gpt-|o\d|chatgpt-)/.test(id)) continue;
    if (vendor === "google" && !/^gem(ini|ma)/.test(id)) continue;
    if (/embedding|realtime|transcrib|tts|image-|audio-|moderation|deep-research/i.test(id)) continue;
    ids.add(id);
  }
  if (!ids.size) throw new Error("No chat models found");
  return [...ids];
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
  vendor: ModelVendor,
  slots: ModelSlots,
): VendorEntry["models"] {
  const out = [...models];
  for (const slot of [slots.main, slots.background, slots.backup]) {
    if (slot?.model.vendor === vendor && !out.some((m) => m.id === slot.model.model)) {
      out.push({ id: slot.model.model, enabled: true });
    }
  }
  return out;
}
