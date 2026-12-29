import { z } from "zod";
import { Effort, type ModelRef, modelKey } from "./brain";
import { Id } from "./ids";
import type { ModelCatalog } from "./model-catalog";

/**
 * A custom provider (M36-5): any OpenAI-compatible server, with an ID, a name, an address and a key of its own.
 *
 * The ID is the first part of each Model ID of the provider: `custom_1a2b…/deepseek-ai/DeepSeek-V4`, with the vendor
 * `openai-compatible`. An older app or server reads this as a normal Model, so a saved choice stays valid, and two
 * providers with the same Model never share a value. Only the request to the provider has the ID without this part.
 *
 * The older provider `openai-compatible` has one address and one key, and no ID. It stays as it is.
 */
export const CustomProviderId = z.string().regex(/^custom_[a-z0-9]{16}$/);
export type CustomProviderId = z.infer<typeof CustomProviderId>;

const PREFIXED = /^(custom_[a-z0-9]{16})\/(.+)$/s;

/** The provider and its own Model ID, or `null` for each other Model. */
export function customModel(ref: {
  vendor: string;
  model: string;
}): { provider: CustomProviderId; model: string } | null {
  const [, provider, model] = (ref.vendor === "openai-compatible" && PREFIXED.exec(ref.model)) || [];
  return provider && model ? { provider, model } : null;
}

export const customModelRef = (provider: CustomProviderId, model: string): ModelRef => ({
  vendor: "openai-compatible",
  model: `${provider}/${model}`,
});

/** What has the key of a Model: the ID of a custom provider, or a `ModelVendor`. Compare this, and never `vendor`. */
export const providerOf = (ref: { vendor: string; model: string }): string => customModel(ref)?.provider ?? ref.vendor;

/** The Model ID that the provider knows. */
export const providerModelId = (ref: { vendor: string; model: string }): string => customModel(ref)?.model ?? ref.model;

/** The same value as `providerOf`, for an entry of the provider list. */
export const entryProvider = (entry: { vendor: string; provider?: string | undefined }): string =>
  entry.provider ?? entry.vendor;

/**
 * The query parameter of an app that knows custom providers. An earlier app reads each of them as the one old provider
 * `openai-compatible`, so the provider list leaves them out when the parameter is absent. See `KNOWS_VENDORS`.
 */
export const KNOWS_CUSTOM_PROVIDERS = { name: "custom", value: "1" } as const;

export const MAX_CUSTOM_PROVIDERS = 20;

/** Untrusted text: no control, format, or bidirectional characters. */
export const CustomProviderName = z
  .string()
  .trim()
  .min(1, "Enter a name.")
  .max(40, "Use 40 characters or fewer.")
  .regex(/^\P{C}*$/u, "Remove the hidden characters.");

/** A Model ID that the User types, or that the list of a provider has. With the ID of the provider, it fits `ModelRef`. */
export const CustomModelId = z
  .string()
  .trim()
  .min(1)
  .max(176)
  .regex(/^[^\s\p{C}]+$/u);

const address = z.string().trim().min(1).max(500);
const key = z.string().trim().min(8).max(8192);

/** `attempt` names one test of a connection, so that the User can cancel it. */
export const AddCustomProviderInput = z.object({ attempt: Id, name: CustomProviderName, baseUrl: address, key });
export type AddCustomProviderInput = z.infer<typeof AddCustomProviderInput>;

/** A `baseUrl` with a different host needs a `key`. */
export const ChangeCustomProviderInput = z.object({
  attempt: Id,
  name: CustomProviderName.optional(),
  baseUrl: address.optional(),
  key: key.optional(),
});
export type ChangeCustomProviderInput = z.infer<typeof ChangeCustomProviderInput>;

export const CancelCustomProviderInput = z.object({ attempt: Id });
export type CancelCustomProviderInput = z.infer<typeof CancelCustomProviderInput>;

export const CustomProviderField = z.enum(["name", "address", "key"]);
export type CustomProviderField = z.infer<typeof CustomProviderField>;

/** Why nothing was saved. `message` is a sentence of Duck Bot, never text of the provider. */
export const CustomProviderFailure = z.object({
  status: z.literal("failed"),
  field: CustomProviderField,
  message: z.string(),
});
export type CustomProviderFailure = z.infer<typeof CustomProviderFailure>;

/** The levels that the User selected for a Model of a custom provider. The vendor value of `Extra` is `xhigh`. */
export function withCustomModels(
  catalog: ModelCatalog,
  models: ReadonlyArray<{ id: string; effort?: Effort[] | undefined }>,
): ModelCatalog {
  const entries = models.flatMap(({ id, effort }) => {
    const ref = { vendor: "openai-compatible", model: id };
    if (!effort?.length || !customModel(ref)) return [];
    const levels = Object.fromEntries(effort.filter((e) => e !== "extra").map((e) => [e, e]));
    const extra = effort.includes("extra") ? { extra: "xhigh" as const } : {};
    return [[modelKey(ref), { effort: levels, type: "chat" as const, ...extra }] as const];
  });
  return entries.length ? { ...catalog, ...Object.fromEntries(entries) } : catalog;
}

/** The host that gets the key, with its port. `null`: the text is not an address. */
export function addressHost(baseUrl: string): string | null {
  try {
    return new URL(baseUrl.trim()).host || null;
  } catch {
    return null;
  }
}
