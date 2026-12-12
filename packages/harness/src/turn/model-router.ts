import { canonicalModelId, type ModelRef, type ModelVendor } from "@duckbot/domain";

/**
 * The compatible adapter uses Responses for direct GPT-6 calls with tools. Other calls use Chat Completions.
 * - `MODEL_BASE_URL` set (dev, CI, `emulate`): that URL, canonical model ID.
 * - `AI_GATEWAY_URL` set (production): AI Gateway unified `/compat` endpoint, model id
 *   `<vendor>/<model>`, BYOK Key passed per request.
 * - Neither: the vendor's own OpenAI-compatible endpoint.
 */
export interface ModelEndpoint {
  baseURL: string;
  model: string;
  /** Host that receives the BYOK Key; checked against the Secret binding. */
  host: string;
  viaGateway: boolean;
}

const VENDOR_BASE_URLS: Record<ModelVendor, string | null> = {
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  google: "https://generativelanguage.googleapis.com/v1beta/openai",
  "workers-ai": null,
  "vercel-ai-gateway": "https://ai-gateway.vercel.sh/v1",
  openrouter: "https://openrouter.ai/api/v1",
  // Needs MODEL_BASE_URL or a gateway; there is no default host.
  "openai-compatible": null,
};

const GATEWAY_PROVIDER: Record<ModelVendor, string> = {
  openai: "openai",
  anthropic: "anthropic",
  google: "google-ai-studio",
  openrouter: "openrouter",
  "workers-ai": "workers-ai",
  "vercel-ai-gateway": "vercel-ai-gateway",
  "openai-compatible": "openai",
};

export interface RouterConfig {
  MODEL_BASE_URL?: string;
  AI_GATEWAY_URL?: string;
}

export class ModelRoutingError extends Error {}

export function workersBase(url?: string | null): string {
  if (!url || !/^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/[a-f0-9]{32}\/ai\/v1$/.test(url))
    throw new ModelRoutingError("Enter a valid Cloudflare account ID.");
  return url;
}
export function modelProtocol(ref: ModelRef, viaGateway: boolean) {
  return !viaGateway &&
    ref.vendor === "openai" &&
    /^gpt-(?:6|5\.6-luna)(?:[.-]|$)/i.test(canonicalModelId(ref.vendor, ref.model))
    ? "responses"
    : "chat-completions";
}

export function modelOptions(ref: ModelRef, viaGateway: boolean) {
  const protocol = modelProtocol(ref, viaGateway);
  return {
    api: protocol,
    ...(protocol === "responses"
      ? {
          defaultModelOptions: { store: false },
          reasoning: { levels: { low: "low", medium: "medium", high: "high" }, budget: false as const },
        }
      : {}),
  } as const;
}
export function resolveModelEndpoint(
  config: RouterConfig,
  ref: ModelRef,
  vendorBaseUrl?: string | null,
): ModelEndpoint {
  ref = { ...ref, model: canonicalModelId(ref.vendor, ref.model) };
  if (config.MODEL_BASE_URL) {
    const baseURL = config.MODEL_BASE_URL.replace(/\/$/, "");
    return { baseURL, model: ref.model, host: new URL(baseURL).host, viaGateway: true };
  }
  if (ref.vendor === "workers-ai") {
    const baseURL = workersBase(vendorBaseUrl);
    return { baseURL, model: ref.model, host: new URL(baseURL).host, viaGateway: false };
  }
  // A User-added OpenAI-compatible vendor has its own HTTPS base URL (Settings `Models`).
  if (ref.vendor === "openai-compatible" && vendorBaseUrl) {
    const baseURL = vendorBaseUrl.replace(/\/$/, "");
    return { baseURL, model: ref.model, host: new URL(baseURL).host, viaGateway: false };
  }
  if (config.AI_GATEWAY_URL && ref.vendor !== "vercel-ai-gateway") {
    const baseURL = `${config.AI_GATEWAY_URL.replace(/\/$/, "")}/compat`;
    return {
      baseURL,
      model: `${GATEWAY_PROVIDER[ref.vendor]}/${ref.model}`,
      host: new URL(baseURL).host,
      viaGateway: true,
    };
  }
  const base = VENDOR_BASE_URLS[ref.vendor];
  if (!base) throw new ModelRoutingError(`No endpoint for vendor ${ref.vendor}. Set MODEL_BASE_URL or AI_GATEWAY_URL.`);
  return { baseURL: base, model: ref.model, host: new URL(base).host, viaGateway: false };
}

/** Hosts allowed to receive a BYOK Key besides the vendor host (gateway or dev emulator). */
export function gatewayHosts(config: RouterConfig): string[] {
  const hosts: string[] = [];
  for (const url of [config.MODEL_BASE_URL, config.AI_GATEWAY_URL]) {
    if (url) hosts.push(new URL(url).host);
  }
  return hosts;
}
