import { classifyAppTool, type ActionClass } from "@duckbot/domain";

/**
 * Composio BYOK client (Tool Router v3.1, REST). The User's Composio API key goes in
 * `x-api-key` and never leaves this module; App OAuth tokens stay at Composio.
 *
 * - Session: `POST /api/v3.1/tool_router/session` (one per User and config hash).
 *   Destructive tools are switched off with `tags.disable: ["destructiveHint"]` when Policy
 *   denies `destructive`.
 * - Meta tools (`COMPOSIO_SEARCH_TOOLS`): `POST .../session/{id}/execute_meta` `{slug, arguments}`.
 * - App tools: `POST .../session/{id}/execute` `{tool_slug, arguments}`.
 * - Sign-in link: `POST .../session/{id}/link` `{toolkit}` -> `{redirect_url, connected_account_id}`.
 * - Connections: `GET .../session/{id}/toolkits?is_connected=true`.
 * - Disconnect: `DELETE /api/v3/connected_accounts/{id}`.
 */

export const DEFAULT_COMPOSIO_API_URL = "https://backend.composio.dev";

export class ComposioError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ComposioError";
  }
}

export interface ComposioSessionConfig {
  /** Toolkits the Bot may use (Bot Panel `Apps` toggles). Empty = every toolkit. */
  toolkits?: string[];
  /** Switch off tools tagged `destructiveHint` (Policy denies `destructive`). */
  disableDestructive?: boolean;
}

export interface AppToolMatch {
  slug: string;
  toolkit: string;
  description: string;
  actionClass: ActionClass;
  inputSchema: unknown;
}

export interface ComposioClientOptions {
  apiKey: string;
  baseUrl?: string;
  fetch?: typeof fetch;
}

export class ComposioClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: ComposioClientOptions) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_COMPOSIO_API_URL).replace(/\/$/, "");
    this.fetchImpl = options.fetch ?? ((i, init) => fetch(i, init));
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers: { "x-api-key": this.options.apiKey, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    if (!res.ok) {
      let message = `Composio request failed (${res.status})`;
      try {
        const parsed = JSON.parse(text) as { error?: { message?: string } | string };
        const m = typeof parsed.error === "string" ? parsed.error : parsed.error?.message;
        if (m) message = `${message}: ${m.slice(0, 200)}`;
      } catch {
        // keep the status message
      }
      throw new ComposioError(message, res.status);
    }
    return (text ? JSON.parse(text) : {}) as T;
  }

  async createSession(userId: string, config: ComposioSessionConfig = {}): Promise<string> {
    const body: Record<string, unknown> = {
      user_id: userId,
      manage_connections: { enable: false },
      workbench: { enable: false },
    };
    if (config.toolkits && config.toolkits.length > 0) body.toolkits = { enable: config.toolkits };
    if (config.disableDestructive) body.tags = { disable: ["destructiveHint"] };
    const res = await this.call<{ session_id?: string; id?: string }>("POST", "/api/v3.1/tool_router/session", body);
    const id = res.session_id ?? res.id;
    if (!id) throw new ComposioError("Composio did not return a session id", 502);
    return id;
  }

  async searchTools(sessionId: string, query: string): Promise<AppToolMatch[]> {
    const res = await this.call<{ result_type?: string; data?: unknown; error?: string | null }>(
      "POST",
      `/api/v3.1/tool_router/session/${encodeURIComponent(sessionId)}/execute_meta`,
      { slug: "COMPOSIO_SEARCH_TOOLS", arguments: { queries: [{ use_case: query }] } },
    );
    if (res.result_type && res.result_type !== "completed") {
      throw new ComposioError(res.error ?? "Composio search failed", 502);
    }
    return parseSearch(res.data);
  }

  async executeTool(sessionId: string, slug: string, args: Record<string, unknown>): Promise<unknown> {
    const res = await this.call<{ result_type?: string; data?: unknown; error?: string | null; message?: string }>(
      "POST",
      `/api/v3.1/tool_router/session/${encodeURIComponent(sessionId)}/execute`,
      { tool_slug: slug, arguments: args },
    );
    if (res.result_type === "blocked") throw new ComposioError(res.message ?? "Blocked by Composio", 403);
    if (res.result_type === "failed") throw new ComposioError(res.error || "The App tool failed", 502);
    return res.data ?? null;
  }

  async link(sessionId: string, toolkit: string): Promise<{ redirectUrl: string; connectedAccountId: string | null }> {
    const res = await this.call<{ redirect_url?: string; connected_account_id?: string }>(
      "POST",
      `/api/v3.1/tool_router/session/${encodeURIComponent(sessionId)}/link`,
      { toolkit },
    );
    if (!res.redirect_url) throw new ComposioError("Composio did not return a sign-in link", 502);
    return { redirectUrl: res.redirect_url, connectedAccountId: res.connected_account_id ?? null };
  }

  async connectedToolkits(sessionId: string): Promise<Array<{ toolkit: string; connectedAccountId: string | null }>> {
    const res = await this.call<{
      items?: Array<{ slug?: string; connection?: { connected_account?: { id?: string } } | null }>;
    }>("GET", `/api/v3.1/tool_router/session/${encodeURIComponent(sessionId)}/toolkits?is_connected=true`);
    return (res.items ?? [])
      .filter((i): i is { slug: string; connection?: { connected_account?: { id?: string } } | null } => !!i.slug)
      .map((i) => ({ toolkit: i.slug, connectedAccountId: i.connection?.connected_account?.id ?? null }));
  }

  async deleteConnectedAccount(id: string): Promise<void> {
    await this.call("DELETE", `/api/v3/connected_accounts/${encodeURIComponent(id)}`);
  }
}

/** Read `COMPOSIO_SEARCH_TOOLS` data: `results[].primary_tool_slugs` plus `tool_schemas[slug]`. */
export function parseSearch(data: unknown): AppToolMatch[] {
  const d = (data ?? {}) as {
    results?: Array<{ primary_tool_slugs?: string[]; related_tool_slugs?: string[] }>;
    tool_schemas?: Record<string, { description?: string; toolkit?: string; tags?: string[]; input_schema?: unknown }>;
  };
  const schemas = d.tool_schemas ?? {};
  const slugs = new Set<string>();
  for (const r of d.results ?? []) {
    for (const s of [...(r.primary_tool_slugs ?? []), ...(r.related_tool_slugs ?? [])]) slugs.add(s);
  }
  for (const s of Object.keys(schemas)) slugs.add(s);
  return [...slugs].slice(0, 20).map((slug) => {
    const schema = schemas[slug] ?? {};
    const toolkit = (schema.toolkit ?? slug.split("_")[0] ?? "").toLowerCase();
    return {
      slug,
      toolkit,
      description: (schema.description ?? "").slice(0, 500),
      actionClass: classifyAppTool(slug, schema.tags ?? []),
      inputSchema: schema.input_schema ?? null,
    };
  });
}

/**
 * Defense-in-depth check: when `toolkits` is provided, allow only tools whose toolkit prefix
 * matches one of the connected and enabled toolkits (case-insensitive).
 */
export function isAppToolAllowed(slug: string, toolkits?: ReadonlyArray<string>): boolean {
  if (toolkits === undefined) return true;
  const lowerSlug = slug.trim().toLowerCase();
  const prefix = lowerSlug.split("_")[0] ?? "";
  if (!prefix) return false;
  return toolkits.some((t) => {
    const allowed = t.trim().toLowerCase();
    return allowed.length > 0 && (allowed === prefix || lowerSlug.startsWith(`${allowed}_`));
  });
}

/** Stable hash of a session config, so one Composio session is reused per config. */
export async function sessionConfigHash(userId: string, config: ComposioSessionConfig): Promise<string> {
  const text = JSON.stringify([userId, [...(config.toolkits ?? [])].sort(), config.disableDestructive === true]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)]
    .slice(0, 12)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// ---------------------------------------------------------------------------------------------
// Trigger webhook verification (Standard Webhooks, as Composio signs them)
// ---------------------------------------------------------------------------------------------

export const WEBHOOK_TOLERANCE_SECONDS = 300;

export class WebhookVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebhookVerificationError";
  }
}

function b64(bytes: ArrayBuffer): string {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s);
}

function secretBytes(secret: string): Uint8Array {
  // `whsec_<base64>` secrets carry raw bytes; other secrets are used as UTF-8 text.
  if (secret.startsWith("whsec_")) {
    const raw = atob(secret.slice(6));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  }
  return new TextEncoder().encode(secret);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function signWebhook(secret: string, id: string, timestamp: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new Uint8Array(secretBytes(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${timestamp}.${body}`));
  return `v1,${b64(sig)}`;
}

/**
 * Verify `webhook-id`, `webhook-timestamp`, and `webhook-signature` (`v1,<base64>`, space
 * separated list) over `${id}.${timestamp}.${rawBody}`, with a 300 s tolerance.
 */
export async function verifyComposioWebhook(
  secret: string,
  headers: Headers,
  rawBody: string,
  nowMs: number = Date.now(),
): Promise<void> {
  const id = headers.get("webhook-id");
  const timestamp = headers.get("webhook-timestamp");
  const signature = headers.get("webhook-signature");
  if (!id || !timestamp || !signature) throw new WebhookVerificationError("Missing webhook headers");
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowMs / 1000 - ts) > WEBHOOK_TOLERANCE_SECONDS) {
    throw new WebhookVerificationError("Webhook timestamp outside tolerance");
  }
  const expected = await signWebhook(secret, id, timestamp, rawBody);
  const ok = signature.split(" ").some((s) => timingSafeEqual(s.trim(), expected));
  if (!ok) throw new WebhookVerificationError("Invalid webhook signature");
}
