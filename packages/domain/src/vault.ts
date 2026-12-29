import { z } from "zod";
import { CloudflareAccountId, ModelVendor } from "./brain";
import { CustomProviderId } from "./custom-provider";
import { Id, Timestamp } from "./ids";

/**
 * Vault (ADR 0008): a Bot sees only Secret names. Values never enter prompts, chat messages,
 * Memory, or logs. The schemas below hold metadata only; there is deliberately no value field
 * on any type that leaves the server, except `SaveSecretInput` (client -> Vault, write-only).
 */

export const SecretName = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Z][A-Z0-9_]*$/, "Use UPPER_SNAKE_CASE");
export type SecretName = z.infer<typeof SecretName>;

export const SecretKind = z.enum(["model-key", "composio-key", "instabox-key", "infisical", "app", "tool"]);
export type SecretKind = z.infer<typeof SecretKind>;

export const VaultBackend = z.enum(["built-in", "infisical"]);
export type VaultBackend = z.infer<typeof VaultBackend>;

/** Host-plus-header binding: the value is injected only into requests to `host` in `header`. */
export const SecretBinding = z.object({
  host: z
    .string()
    .min(1)
    .max(253)
    .regex(/^[a-z0-9.-]+(?::\d+)?$/, "Host name without scheme or path"),
  header: z.string().min(1).max(64),
  /** Value prefix, for example `Bearer `. */
  scheme: z.string().max(16).default(""),
});
export type SecretBinding = z.infer<typeof SecretBinding>;

export const SecretMetadata = z.object({
  id: Id,
  name: SecretName,
  kind: SecretKind,
  backend: VaultBackend.default("built-in"),
  vendor: ModelVendor.nullable().default(null),
  binding: SecretBinding,
  /** Last 4 characters, for recognition only (for example `••••a1b2`). */
  hint: z.string().max(8),
  /** Date of the last use in the time zone of the User. Null: not used yet. */
  lastUsedOn: z.iso.date().nullable().default(null),
  /** The custom provider of this key. `vendor` is then null, because an older version knows one key for each vendor. */
  provider: z.object({ id: CustomProviderId, name: z.string() }).optional().catch(undefined),
  /** False: the value is in an Infisical project that is not connected now. */
  available: z.boolean().default(true),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type SecretMetadata = z.infer<typeof SecretMetadata>;

/** Write-only input. The value goes straight to Vault and is never echoed back. */
export const SaveSecretInput = z.object({
  name: SecretName,
  kind: SecretKind,
  vendor: ModelVendor.nullable().default(null),
  binding: SecretBinding,
  value: z.string().min(8).max(8192),
  /** Answering a `request_secret` card. The server then uses the card's name and binding. */
  requestId: Id.optional(),
  /** Only for the Workers AI card of the first run. The server saves both values, or none. */
  accountId: CloudflareAccountId.optional(),
  /** Where the value is stored. Default: the User's default backend (Settings `Vault`). */
  backend: VaultBackend.optional(),
});
export type SaveSecretInput = z.infer<typeof SaveSecretInput>;

/**
 * Masked `request_secret` card input (server side or onboarding). Host-plus-header bound: the
 * saved value is only ever injected into requests to `binding.host` in `binding.header`.
 */
export const CreateSecretRequestInput = z.object({
  name: SecretName,
  kind: SecretKind,
  vendor: ModelVendor.nullable().default(null),
  binding: SecretBinding,
  purpose: z.string().min(1).max(300),
});
export type CreateSecretRequestInput = z.infer<typeof CreateSecretRequestInput>;

// ---------------------------------------------------------------------------------------------
// User-owned Infisical (Vault v2, ADR 0008)
// ---------------------------------------------------------------------------------------------

/** Infisical connection without its client secret (that one is sealed in built-in Vault). */
export const InfisicalConfig = z.object({
  /** HTTPS origin, for example `https://app.infisical.com` or a self-hosted origin. */
  siteUrl: z.url(),
  clientId: z.string().min(1).max(200),
  projectId: z.string().min(1).max(200),
  environment: z.string().min(1).max(64).default("prod"),
  secretPath: z.string().min(1).max(200).default("/duckbot"),
  /** Agent Vault project for Computer/Desktop proxy sessions (M3). Null = not configured. */
  agentVaultProjectId: z.string().max(200).nullable().default(null),
  /** Backend for new Secrets. */
  defaultBackend: VaultBackend.default("built-in"),
  connectedAt: Timestamp.nullable().default(null),
});
export type InfisicalConfig = z.infer<typeof InfisicalConfig>;

export const InfisicalConfigInput = InfisicalConfig.omit({ connectedAt: true }).extend({
  /** Machine Identity client secret (Universal Auth). Write-only. */
  clientSecret: z.string().min(8).max(1024),
});
export type InfisicalConfigInput = z.infer<typeof InfisicalConfigInput>;

export const VaultStatus = z.object({
  defaultBackend: VaultBackend,
  infisical: InfisicalConfig.nullable(),
});
export type VaultStatus = z.infer<typeof VaultStatus>;

/** Agent Vault service types that may carry Secrets. Database and SSH never go through it (ADR 0008). */
export const AGENT_VAULT_ALLOWED_SERVICE_TYPES = ["http"] as const;
export const AGENT_VAULT_FORBIDDEN_SERVICE_TYPES = [
  "database",
  "ssh",
  "postgres",
  "mysql",
  "redis",
  "mongodb",
] as const;

/** Masked `request_secret` card (Request Secret Card). Carries no value. */
export const SecretRequest = z.object({
  id: Id,
  botId: Id,
  name: SecretName,
  kind: SecretKind,
  vendor: ModelVendor.nullable().default(null),
  binding: SecretBinding,
  /** Plain-words reason shown on the card. */
  purpose: z.string().max(300),
  status: z.enum(["pending", "saved", "cancelled"]),
  createdAt: Timestamp,
  resolvedAt: Timestamp.nullable(),
});
export type SecretRequest = z.infer<typeof SecretRequest>;

/** Default binding per Model vendor (vendor API host + auth header). */
export const MODEL_KEY_BINDINGS: Record<z.infer<typeof ModelVendor>, SecretBinding> = {
  openai: { host: "api.openai.com", header: "authorization", scheme: "Bearer " },
  anthropic: { host: "api.anthropic.com", header: "x-api-key", scheme: "" },
  google: { host: "generativelanguage.googleapis.com", header: "x-goog-api-key", scheme: "" },
  "workers-ai": { host: "api.cloudflare.com", header: "authorization", scheme: "Bearer " },
  "vercel-ai-gateway": { host: "ai-gateway.vercel.sh", header: "authorization", scheme: "Bearer " },
  openrouter: { host: "openrouter.ai", header: "authorization", scheme: "Bearer " },
  "openai-compatible": { host: "localhost", header: "authorization", scheme: "Bearer " },
  elevenlabs: { host: "api.elevenlabs.io", header: "xi-api-key", scheme: "" },
};

export const MODEL_KEY_NAMES: Record<z.infer<typeof ModelVendor>, SecretName> = {
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  google: "GOOGLE_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
  "workers-ai": "WORKERS_AI_TOKEN",
  "vercel-ai-gateway": "VERCEL_AI_GATEWAY_KEY",
  "openai-compatible": "MODEL_API_KEY",
  elevenlabs: "ELEVENLABS_API_KEY",
};

export function secretHint(value: string): string {
  return value.length <= 4 ? "••••" : `••••${value.slice(-4)}`;
}

/**
 * True when a request to `url` may carry this Secret. `gatewayHosts` lists hosts that forward
 * to the vendor on the User's behalf (Cloudflare AI Gateway, or `emulate` in local dev).
 */
export function bindingAllows(binding: SecretBinding, url: string, gatewayHosts: ReadonlyArray<string> = []): boolean {
  let host: string;
  try {
    host = new URL(url).host.toLowerCase();
  } catch {
    return false;
  }
  return host === binding.host || gatewayHosts.includes(host);
}
