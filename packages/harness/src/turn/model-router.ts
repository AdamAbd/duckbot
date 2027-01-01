import {
  supportsAdvancedModel,
  canonicalModelId,
  effortForModel,
  effortOf,
  providerModelId,
  supportsFast,
  type AdvancedSlot,
  type ModelCatalog,
  type ModelRef,
  type ModelVendor,
  type SlotAssignment,
  type VendorEffortValue,
} from "@duckbot/domain";
import type { AnyTextAdapter } from "@tanstack/ai";
import { ANTHROPIC_MODELS, AnthropicTextAdapter } from "@tanstack/ai-anthropic";
import { openaiCompatibleText } from "@tanstack/ai-openai/compatible";
import { gatewayHeaders, type GatewayConfig } from "./ai-gateway";
import { geminiAdapter, geminiThinking, openRouterAdapter } from "./native-adapters";

/**
 * Where one Model call goes, and in which protocol.
 * - `MODEL_BASE_URL` set (dev, CI, `emulate`): that URL, canonical model ID, Chat Completions. OpenRouter
 *   keeps its own adapter, because its API has the same path.
 * - `AI_GATEWAY_URL` set (production): the path of the vendor in AI Gateway (`GATEWAY_PATHS`), BYOK Key passed per
 *   request. A call without a documented path goes to the vendor, as without a gateway.
 * - Neither: the vendor's own endpoint.
 *
 * The protocol follows the vendor rules for Effort with tools:
 * - OpenAI: Chat Completions does not take tools and `reasoning_effort` together from GPT-5.4 on.
 * - Anthropic: the OpenAI-compatible endpoint ignores `reasoning_effort`.
 * - Google: only its own API gives and takes the thought signatures that Gemini 3 needs with tools.
 * - OpenRouter: it documents only its own `reasoning` field.
 */
export type ModelProtocol = "chat-completions" | "responses" | "anthropic-messages" | "gemini" | "openrouter";

export interface ModelEndpoint {
  baseURL: string;
  model: string;
  /** Host that receives the BYOK Key; checked against the Secret binding. */
  host: string;
  viaGateway: boolean;
  protocol: ModelProtocol;
  /** Extra headers of each request to this endpoint. */
  headers: Record<string, string>;
  /** The server of `MODEL_BASE_URL`, not the API of the vendor. It gets no speed. */
  local?: true;
}

const VENDOR_BASE_URLS: Record<ModelVendor, string | null> = {
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  google: "https://generativelanguage.googleapis.com",
  "workers-ai": null,
  "vercel-ai-gateway": "https://ai-gateway.vercel.sh/v1",
  openrouter: "https://openrouter.ai/api/v1",
  // Needs its own address or MODEL_BASE_URL; there is no default host.
  "openai-compatible": null,
  elevenlabs: "https://api.elevenlabs.io/v1",
};

/** One kind of Model call: a chat, or the API of an Advanced Model. */
export type ModelCall = "chat" | AdvancedSlot;

/**
 * The path of each vendor in AI Gateway, for the calls that Cloudflare documents. Checked on 29 December 2026 against
 * https://developers.cloudflare.com/ai-gateway/usage/providers/ and the page of each vendor below it.
 * The `v1beta` of Google is in https://developers.cloudflare.com/ai-gateway/integrations/coding-agents/opencode/
 * The OpenRouter page has its path with and without `v1`. Duck Bot uses the form in "URL structure", without `v1`.
 * `/compat` is deprecated for a call to one Model, so nothing uses it.
 *
 * A call that is not here goes to the vendor directly:
 * - Google pictures: the page has only `models/{model}:{method}`, and Duck Bot calls `/interactions`.
 * - OpenRouter pictures and decisions: the page has only `/chat/completions`.
 * - Workers AI: the key belongs to the Cloudflare account of the User, and the gateway to the account of the server.
 * - Vercel AI Gateway: AI Gateway does not have it.
 * - OpenAI-compatible: the owner of the gateway must make a custom provider for each address first.
 */
const GATEWAY_PATHS: Record<ModelVendor, Partial<Record<ModelCall, string>>> = {
  // The page replaces `https://api.openai.com/v1`, so it has each API.
  openai: { chat: "openai", image: "openai", speech: "openai", transcription: "openai" },
  anthropic: { chat: "anthropic" },
  google: { chat: "google-ai-studio" },
  openrouter: { chat: "openrouter" },
  elevenlabs: { speech: "elevenlabs" },
  "workers-ai": {},
  "vercel-ai-gateway": {},
  "openai-compatible": {},
};

export interface RouterConfig extends GatewayConfig {
  MODEL_BASE_URL?: string;
}

export class ModelRoutingError extends Error {}

export function workersBase(url?: string | null): string {
  if (!url || !/^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/[a-f0-9]{32}\/ai\/v1$/.test(url))
    throw new ModelRoutingError("Enter a valid Cloudflare account ID.");
  return url;
}

export function modelProtocol(ref: ModelRef): ModelProtocol {
  if (ref.vendor === "anthropic") return "anthropic-messages";
  if (ref.vendor === "google") return "gemini";
  if (ref.vendor === "openrouter") return "openrouter";
  return ref.vendor === "openai" &&
    /^gpt-(?:5\.(?:[4-9]|\d{2,})|[6-9]|\d{2,})(?:[.-]|$)/i.test(canonicalModelId(ref.vendor, ref.model))
    ? "responses"
    : "chat-completions";
}

export function resolveModelEndpoint(
  config: RouterConfig,
  ref: ModelRef,
  vendorBaseUrl?: string | null,
  call: ModelCall = "chat",
): ModelEndpoint {
  // A custom provider does not know the ID that Duck Bot gave it.
  ref = { ...ref, model: canonicalModelId(ref.vendor, providerModelId(ref)) };
  const chat = { protocol: "chat-completions", headers: {} } as const;
  const protocol = modelProtocol(ref);
  if (config.MODEL_BASE_URL) {
    const baseURL = config.MODEL_BASE_URL.replace(/\/$/, "");
    const own = protocol === "openrouter" ? { protocol } : {};
    return { baseURL, model: ref.model, host: new URL(baseURL).host, viaGateway: true, local: true, ...chat, ...own };
  }
  if (ref.vendor === "workers-ai") {
    const baseURL = workersBase(vendorBaseUrl);
    return { baseURL, model: ref.model, host: new URL(baseURL).host, viaGateway: false, ...chat };
  }
  // A User-added OpenAI-compatible vendor has its own HTTPS base URL (Settings `Models`).
  if (ref.vendor === "openai-compatible" && vendorBaseUrl) {
    const baseURL = vendorBaseUrl.replace(/\/$/, "");
    return { baseURL, model: ref.model, host: new URL(baseURL).host, viaGateway: false, ...chat };
  }
  const path = GATEWAY_PATHS[ref.vendor][call];
  if (config.AI_GATEWAY_URL && path) {
    const baseURL = `${config.AI_GATEWAY_URL.replace(/\/$/, "")}/${path}`;
    return {
      baseURL,
      model: ref.model,
      host: new URL(baseURL).host,
      viaGateway: true,
      protocol,
      headers: gatewayHeaders(config),
    };
  }
  const base = VENDOR_BASE_URLS[ref.vendor];
  if (!base)
    throw new ModelRoutingError(
      `No endpoint for vendor ${ref.vendor}. Add its address in Settings, or set MODEL_BASE_URL.`,
    );
  return { baseURL: base, model: ref.model, host: new URL(base).host, viaGateway: false, protocol, headers: {} };
}

/** The API of the vendor for an Advanced Model, such as the Decisions API of OpenRouter. */
export function resolveAdvancedEndpoint(
  config: RouterConfig,
  slot: AdvancedSlot,
  ref: ModelRef,
  vendorBaseUrl?: string | null,
): Omit<ModelEndpoint, "protocol"> {
  if (!supportsAdvancedModel(slot, ref)) throw new ModelRoutingError(`No ${slot} endpoint for vendor ${ref.vendor}.`);
  const { protocol: _, ...endpoint } = resolveModelEndpoint(config, ref, vendorBaseUrl, slot);
  if (ref.vendor === "workers-ai") {
    const base = endpoint.baseURL.replace(/\/v1$/, "");
    return { ...endpoint, baseURL: `${base}/run/${endpoint.model}` };
  }
  if (ref.vendor === "vercel-ai-gateway" && (slot === "speech" || slot === "transcription")) {
    const base = endpoint.baseURL.replace(/\/v1$/, "");
    return {
      ...endpoint,
      baseURL: `${base}/v4/ai/${slot}-model`,
      headers: {
        "ai-model-id": ref.model,
        "ai-gateway-protocol-version": "0.0.1",
        [`ai-${slot}-model-specification-version`]: "4",
      },
    };
  }
  return { ...endpoint, model: ref.model };
}

/** Hosts allowed to receive a BYOK Key besides the vendor host (gateway or dev emulator). */
export function gatewayHosts(config: RouterConfig): string[] {
  const hosts: string[] = [];
  for (const url of [config.MODEL_BASE_URL, config.AI_GATEWAY_URL]) {
    if (url) hosts.push(new URL(url).host);
  }
  return hosts;
}

/** `fetch` that changes the JSON body of each request. The Anthropic adapter drops fields it does not know. */
function withBody(change: Record<string, unknown>, send: typeof fetch): typeof fetch {
  return (url, init) => {
    if (typeof init?.body !== "string") return send(url, init);
    const body = { ...(JSON.parse(init.body) as Record<string, unknown>), ...change };
    return send(url, { ...init, body: JSON.stringify(body) });
  };
}

export interface RoutedModel {
  adapter: AnyTextAdapter;
  /** `chat({ reasoning })` level. */
  reasoning?: VendorEffortValue;
  /** `chat({ modelOptions })`: Effort fields that the adapter has no level for. */
  modelOptions?: Record<string, unknown>;
  /**
   * The Model must get its signed thinking back after a tool call. Duck Bot does not store it, so
   * an Approval continuation runs without Effort.
   */
  signedThinking?: boolean;
}

/**
 * The adapter, and the Effort and speed fields for one Model Slot assignment. A Model without the saved level gets the
 * nearest one, and a Model without Fast gets no speed: so a Backup Model always gets a valid request.
 */
export function createModelAdapter(
  assignment: SlotAssignment,
  endpoint: ModelEndpoint,
  options: { apiKey: string; fetch?: typeof fetch; catalog?: ModelCatalog },
): RoutedModel {
  const { protocol, model } = endpoint;
  const request = options.fetch ?? ((url, init) => fetch(url, init));
  // A redirect must never take the BYOK Key to a different host.
  const direct: typeof fetch = (url, init) => request(url, { ...init, redirect: "manual" });
  const common = { apiKey: options.apiKey, defaultHeaders: endpoint.headers, fetch: direct };
  const effort = effortForModel(assignment.model, effortOf(assignment), options.catalog);
  const fast = assignment.speed === "fast" && !endpoint.local && supportsFast(assignment.model, options.catalog);

  const native = { apiKey: options.apiKey, baseURL: endpoint.baseURL, headers: endpoint.headers, fetch: direct };
  if (protocol === "gemini")
    return {
      adapter: geminiAdapter(model, native),
      ...(effort ? { modelOptions: geminiThinking(model, effort) } : {}),
    };
  if (protocol === "openrouter") {
    // The adapter writes this as `service_tier`.
    const modelOptions = { ...(effort ? { reasoning: { effort } } : {}), ...(fast ? { serviceTier: "fast" } : {}) };
    return { adapter: openRouterAdapter(model, native), ...(effort || fast ? { modelOptions } : {}) };
  }

  if (protocol === "anthropic-messages") {
    const known = (id: string) => (ANTHROPIC_MODELS as readonly string[]).includes(id);
    // The adapter knows a dated snapshot by its alias. The request keeps the exact Model ID.
    const alias = model.replace(/-\d{8}$/, "");
    const id = !known(model) && known(alias) ? alias : model;
    let send = direct;
    if (id !== model) send = withBody({ model }, send);
    // A new Model that the adapter does not list yet.
    else if (effort && !known(model)) send = withBody({ output_config: { effort } }, send);
    if (fast) send = withBody({ speed: "fast" }, send);
    const adapter = new AnthropicTextAdapter(
      {
        ...common,
        fetch: send,
        // `api-key`: a login token of a vendor account must never work here (ADR 0009).
        auth: "api-key",
        baseURL: endpoint.baseURL.replace(/\/v1$/, ""),
      },
      id as (typeof ANTHROPIC_MODELS)[number],
    ) as unknown as AnyTextAdapter;
    return effort && known(id) ? { adapter, reasoning: effort, signedThinking: /-4-5(?:-|$)/.test(id) } : { adapter };
  }

  const adapter = openaiCompatibleText(model, {
    ...common,
    baseURL: endpoint.baseURL,
    api: protocol,
    ...(protocol === "responses" ? { defaultModelOptions: { store: false } } : {}),
    ...(effort ? { reasoning: { levels: { [effort]: effort }, budget: false } } : {}),
  } as Parameters<typeof openaiCompatibleText>[1]) as unknown as AnyTextAdapter;
  return {
    adapter,
    ...(effort ? { reasoning: effort } : {}),
    ...(fast ? { modelOptions: { service_tier: "fast" } } : {}),
  };
}
