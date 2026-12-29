import {
  MAX_APP_ACCOUNTS,
  classifyAppTool,
  toolkitOfSlug,
  type ActionClass,
  type AppAccountChoices,
  type BotSettings,
} from "@duckbot/domain";

/**
 * Composio BYOK client (Tool Router v3.1, REST). The User's Composio API key goes in
 * `x-api-key` and never leaves this module; App OAuth tokens stay at Composio.
 *
 * - Session: `POST /api/v3.1/tool_router/session` (one per User and config hash). Multi-account mode is
 *   always on. `connected_accounts` pins the accounts, because a search has no account field.
 *   Destructive tools are switched off with `tags.disable: ["destructiveHint"]` when Policy
 *   denies `destructive`.
 * - Meta tools (`COMPOSIO_SEARCH_TOOLS`): `POST .../session/{id}/execute_meta` `{slug, arguments}`.
 * - App tools: `POST .../session/{id}/execute` `{tool_slug, arguments, account}`.
 * - Sign-in link: `POST .../session/{id}/link` `{toolkit}` -> `{redirect_url, connected_account_id}`.
 * - Connections: `GET /api/v3.1/connected_accounts?user_ids={id}` (pages of 50). The session list gives only one
 *   account for each App.
 * - Key test: `GET /api/v3.1/connected_accounts?limit=1`.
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

/** A list or a key test must not wait longer than this. */
const READ_TIMEOUT_MS = 15_000;
/** More pages than any User can have. It stops a cursor that never ends. */
const MAX_PAGES = 40;

/** The fields of `GET /api/v3.1/connected_accounts` that Duck Bot reads. The answer can also have tokens. */
interface AccountItem {
  id?: string;
  status?: string;
  is_disabled?: boolean;
  toolkit?: { slug?: string };
  state?: { val?: { displayName?: unknown } };
}

export interface ComposioAccount {
  id: string;
  toolkit: string;
  /** Calls can use it. */
  active: boolean;
  /** The name at the vendor, for example an email address. It is personal data and untrusted text. */
  identity: string | null;
}

export interface ComposioAccounts {
  accounts: ComposioAccount[];
  /** Every page came. Only then, an account that is not in `accounts` does not exist. */
  complete: boolean;
}

/** The accounts of each App that a session can use, by toolkit. Only `UserHub` fills it, from its App Accounts. */
export type SessionAccounts = Readonly<Record<string, ReadonlyArray<string>>>;

/**
 * The highest limit of Composio, for a session that makes a sign-in link. An expired account stays at Composio
 * after its new sign-in, and must not stop a sign-in there. `UserHub` keeps the limit of Duck Bot.
 */
const MAX_LINK_ACCOUNTS = 10;

/** One line of plain text, or null. A vendor can put control and direction characters in a name. */
export function oneLine(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return [...text].slice(0, 200).join("") || null;
}

export interface ComposioSessionConfig {
  /** Toolkits the Bot may use (Bot Panel `Apps` toggles). Empty = every toolkit. */
  toolkits?: string[];
  /** Switch off tools tagged `destructiveHint` (Policy denies `destructive`). */
  disableDestructive?: boolean;
}

/** What one Bot can use. It never comes from a Model or a tool argument. */
export interface AppAccess extends ComposioSessionConfig {
  /** The App Accounts that the User turned on or off for this Bot. */
  accountChoices?: AppAccountChoices;
}

/** What the settings of one Bot say about Apps now. */
export type BotAppSettings = Pick<BotSettings, "disabledApps" | "disabledMcpServers" | "appAccountChoices">;

/** An App: by the slug of a Composio tool, by its MCP server, or by its ID. */
export type AppTarget = { slug: string } | { serverId: string } | { app: string };

/** One App Account that a Bot can use for a call. */
export interface BotAppAccount {
  id: string;
  path: "composio" | "mcp";
  name: string | null;
  identity: string | null;
  status: "connected" | "needs-sign-in" | "error";
  connectedAt: number | null;
  /** When Duck Bot got the account. A new sign-in does not change it. */
  createdAt?: number;
  /** Only for `mcp`: each tool name of this account starts with it (`mcpToolName`). */
  toolPrefix?: string;
}

/** All accounts of one App that a Bot can use, through both connection paths. */
export interface BotApp {
  toolkit: string;
  app: string;
  accounts: BotAppAccount[];
  /** The account of the MCP server of this call. */
  serverAccount?: string;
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

  private async call<T>(method: string, path: string, body?: unknown, timeoutMs?: number): Promise<T> {
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
      headers: { "x-api-key": this.options.apiKey, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    if (!res.ok) {
      let message = `Composio request failed (${res.status})`;
      try {
        const parsed = JSON.parse(text) as { error?: { message?: string } | string };
        const m = typeof parsed.error === "string" ? parsed.error : parsed.error?.message;
        // The text of Composio can repeat the key.
        if (m) message = `${message}: ${m.replaceAll(this.options.apiKey, "[redacted]").slice(0, 200)}`;
      } catch {
        // keep the status message
      }
      throw new ComposioError(message, res.status);
    }
    return (text ? JSON.parse(text) : {}) as T;
  }

  /** `accounts`: null only for a sign-in link, because Composio refuses a link to an App with a pinned account. */
  async createSession(
    userId: string,
    config: ComposioSessionConfig,
    accounts: SessionAccounts | null,
  ): Promise<string> {
    const body: Record<string, unknown> = {
      user_id: userId,
      manage_connections: { enable: false },
      workbench: { enable: false },
      multi_account: {
        enable: true,
        max_accounts_per_toolkit: accounts ? MAX_APP_ACCOUNTS : MAX_LINK_ACCOUNTS,
        require_explicit_selection: true,
      },
    };
    if (accounts) body.connected_accounts = accounts;
    if (config.toolkits && config.toolkits.length > 0) body.toolkits = { enable: config.toolkits };
    if (config.disableDestructive) body.tags = { disable: ["destructiveHint"] };
    const res = await this.call<{ session_id?: string; id?: string }>("POST", "/api/v3.1/tool_router/session", body);
    const id = res.session_id ?? res.id;
    if (!id) throw new ComposioError("Composio did not return a session id", 502);
    return id;
  }

  async searchTools(sessionId: string, query: string, toolkits?: ReadonlyArray<string>): Promise<AppToolMatch[]> {
    const res = await this.call<{ result_type?: string; data?: unknown; error?: string | null }>(
      "POST",
      `/api/v3.1/tool_router/session/${encodeURIComponent(sessionId)}/execute_meta`,
      { slug: "COMPOSIO_SEARCH_TOOLS", arguments: { queries: [{ use_case: query }] } },
    );
    if (res.result_type && res.result_type !== "completed") {
      throw new ComposioError(res.error ?? "Composio search failed", 502);
    }
    return parseSearch(res.data, toolkits);
  }

  /** `account`: without it, Composio can choose the account that connected last. */
  async executeTool(sessionId: string, slug: string, args: Record<string, unknown>, account: string): Promise<unknown> {
    if (!account) throw new ComposioError("An App tool needs an account", 400);
    const res = await this.call<{ result_type?: string; data?: unknown; error?: string | null; message?: string }>(
      "POST",
      `/api/v3.1/tool_router/session/${encodeURIComponent(sessionId)}/execute`,
      { tool_slug: slug, arguments: args, account },
    );
    if (res.result_type === "blocked") throw new ComposioError(res.message ?? "Blocked by Composio", 403);
    if (res.result_type === "failed") throw new ComposioError(res.error || "The App tool failed", 502);
    return res.data ?? null;
  }

  async link(sessionId: string, toolkit: string): Promise<{ redirectUrl: string; connectedAccountId: string }> {
    const res = await this.call<{ redirect_url?: string; connected_account_id?: string }>(
      "POST",
      `/api/v3.1/tool_router/session/${encodeURIComponent(sessionId)}/link`,
      { toolkit },
    );
    if (!res.redirect_url) throw new ComposioError("Composio did not return a sign-in link", 502);
    // Without it, nobody knows which account this sign-in connects.
    if (!res.connected_account_id) throw new ComposioError("Composio did not name the account of the sign-in", 502);
    return { redirectUrl: res.redirect_url, connectedAccountId: res.connected_account_id };
  }

  /**
   * Does Composio accept the key? It reads one item and changes nothing. No answer throws, because then
   * nobody knows. The result and the error never have the key or the text of Composio.
   */
  async acceptsKey(): Promise<boolean> {
    // `fetch` refuses such a header, and its error can have the value.
    if (!/^[\x21-\x7e]+$/.test(this.options.apiKey)) return false;
    try {
      await this.call("GET", "/api/v3.1/connected_accounts?limit=1", undefined, READ_TIMEOUT_MS);
      return true;
    } catch (error) {
      const status = error instanceof ComposioError ? error.status : 0;
      if (status === 401 || status === 403) return false;
      throw new ComposioError("Composio did not answer", status || 502);
    }
  }

  /** All accounts of the User, also the ones that expired. */
  async connectedAccounts(userId: string): Promise<ComposioAccounts> {
    const accounts: ComposioAccount[] = [];
    let cursor: string | null = null;
    let total: number | undefined;
    let seen = 0;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const query = new URLSearchParams({ user_ids: userId, limit: "50", ...(cursor ? { cursor } : {}) });
      const res: { items?: AccountItem[]; next_cursor?: string | null; total_items?: number } = await this.call(
        "GET",
        `/api/v3.1/connected_accounts?${query}`,
        undefined,
        READ_TIMEOUT_MS,
      );
      if (!Array.isArray(res.items)) return { accounts, complete: false };
      seen += res.items.length;
      total = res.total_items ?? total;
      for (const item of res.items) {
        if (!item.id || !item.toolkit?.slug) continue;
        accounts.push({
          id: item.id,
          toolkit: item.toolkit.slug.toLowerCase(),
          active: item.status?.toUpperCase() === "ACTIVE" && item.is_disabled !== true,
          identity: oneLine(item.state?.val?.displayName),
        });
      }
      cursor = res.next_cursor || null;
      if (!cursor) return { accounts, complete: total === undefined || seen >= total };
    }
    return { accounts, complete: false };
  }

  async deleteConnectedAccount(id: string): Promise<void> {
    await this.call("DELETE", `/api/v3/connected_accounts/${encodeURIComponent(id)}`);
  }
}

/** Read `COMPOSIO_SEARCH_TOOLS` data: `results[].primary_tool_slugs` plus `tool_schemas[slug]`. `toolkits` are the connected Apps. */
export function parseSearch(data: unknown, toolkits: ReadonlyArray<string> = []): AppToolMatch[] {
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
      actionClass: classifyAppTool(slug, schema.tags ?? [], toolkitOfSlug(slug, [schema.toolkit ?? "", ...toolkits])),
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

/**
 * Stable hash of a session config, so one Composio session is reused per config. `multi-account` separates it from
 * a session of before #225, which uses the account that connected last. `link` separates it from one of before
 * #230, which has a lower limit.
 */
export async function sessionConfigHash(
  userId: string,
  config: ComposioSessionConfig,
  accounts: SessionAccounts | null,
): Promise<string> {
  const text = JSON.stringify([
    userId,
    [...(config.toolkits ?? [])].sort(),
    config.disableDestructive === true,
    accounts ? "multi-account" : "multi-account link",
    accounts && Object.entries(accounts).sort(([a], [b]) => (a < b ? -1 : 1)),
  ]);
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

/** Compares in the same time for each text of the same length. */
export function timingSafeEqual(a: string, b: string): boolean {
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
