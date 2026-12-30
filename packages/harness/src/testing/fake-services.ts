/**
 * Local fakes of the paid or external services the harness calls: Composio (Tool Router v3.1),
 * Infisical (REST v4 + Agent Vault), GitHub (API + raw), and one custom MCP server. Unit tests
 * pass `fake.fetch`; E2E serves `fake.handle` over HTTP. CI never calls a live service.
 *
 * Paths: Composio `/api/v3.1/...`, `/api/v3/...`; Infisical `/api/v1/auth/...`, `/api/v4/...`,
 * `/api/v1/agent-vault/...`; GitHub API `/repos/...`; GitHub raw `/raw/<owner>/<repo>/<sha>/...`;
 * MCP `/mcp`; OAuth `/oauth/authorize|token|userinfo` (one user). Test controls: `POST /__fake/sign-in {email, sub, deny}`, `POST /__fake/composio/connect {toolkit, identity}`, `POST /__fake/composio/expire {toolkit, identity}`, `POST /__fake/infisical {mode}`, `POST /__fake/skills/release`, `GET /__fake/state`.
 */

import { mcpApp } from "@duckbot/domain";

/**
 * How each real server gets a key, and what it does with a wrong one, from its public source (ADR 0015). It is
 * not from the catalog, so a wrong header there fails a test. `null`: HTTP 401 for each request. A text: the tool
 * list is as without a key, and each tool gives this error.
 */
const KEY_SERVERS: Record<string, { header: string; scheme: string; refused: ((tool: string) => string) | null }> = {
  "/exa/mcp": {
    header: "x-api-key",
    scheme: "",
    refused: (tool) => `${tool} error (401): Invalid API key\nTimestamp: 2026-12-29T00:00:00Z`,
  },
  "/context7/mcp": {
    header: "authorization",
    scheme: "Bearer ",
    refused: () => "Invalid API key. Please check your API key. API keys should start with 'ctx7sk' prefix.",
  },
  "/huggingface/mcp": { header: "authorization", scheme: "Bearer ", refused: null },
};

export const FAKE_SKILL_SHA = "0123456789abcdef0123456789abcdef01234567";

/** The version after `POST /__fake/skills/release`. */
export const FAKE_SKILL_NEXT_SHA = "89abcdef0123456789abcdef0123456789abcdef";

/** `userId` null: the account belongs to each user that asks. */
export interface FakeAccount {
  id: string;
  toolkit: string;
  userId: string | null;
  status: "INITIATED" | "ACTIVE" | "EXPIRED";
  /** The name at the vendor (`state.val.displayName`). */
  identity: string | null;
}

/** Composio can put a token in the list of accounts. Duck Bot must never keep it. */
export const FAKE_COMPOSIO_TOKEN = "sample-composio-access-token";

/** The fields of a session that change which account a call uses. */
interface FakeSession {
  user_id: string;
  connected_accounts?: Record<string, string[]>;
  multi_account?: { require_explicit_selection?: boolean };
}

export interface FakeState {
  skillSha: string;
  composioKeys: string[];
  composioSessions: Array<{ id: string; body: unknown }>;
  composioExecutions: Array<{ slug: string; arguments: unknown; account: string | null }>;
  /** The account that each successful tool call used. */
  composioUsed: string[];
  composioAccounts: FakeAccount[];
  /** By `<projectId>/<environment><secretPath>/<name>`: two projects can have the same name. */
  infisicalSecrets: Map<string, string>;
  /** `refuse`: each delete fails with 403. `down`: no answer, as after a timeout. */
  infisicalMode: "ok" | "refuse" | "down";
  infisicalLogins: number;
  agentVaultSessions: unknown[];
  mcpCalls: Array<{ path: string; name: string; arguments: unknown; account?: string }>;
  mcpAuth: string | null;
  /** The User keys that the Apps `exa`, `context7` and `huggingface` accept. */
  appKeys: Set<string>;
  /** Answers of the client to the form of `/mcp/form`. */
  mcpFormAnswers: unknown[];
  oauth: FakeOAuth;
  /** The account at `/oauth/*`. `deny`: the User presses Cancel there. */
  signIn: { sub: string; email: string; deny: boolean };
}

/** The authorization server of `/signin/mcp`. It checks PKCE, the client, `redirect_uri` and `resource`. */
export interface FakeOAuth {
  /** Changes to the discovery documents. `undefined` removes a field. */
  metadata: Record<string, unknown>;
  resource: Record<string, unknown>;
  /** `false`: the registration is refused. */
  register: boolean;
  /** `page`: `/as/authorize` shows `Allow` and `Deny`. Otherwise it returns immediately. */
  page: boolean;
  expiresIn: number | undefined;
  /** Another address for this path, for example `{ "/as/token": "https://other.example.org/" }`. */
  redirects: Record<string, string>;
  clients: Map<string, { redirect_uris: string[]; client_secret?: string }>;
  codes: Map<string, URLSearchParams>;
  /** Who allows the next sign-in. With an account, the answer has an ID token, as at a vendor with OpenID Connect. */
  account: { sub: string; email?: string } | null;
  /** The number of the sign-in of each access token and refresh token, and its account. */
  grants: Map<string, { id: number; sub: string | null }>;
  /** Access tokens that `/signin/mcp` accepts. */
  tokens: Set<string>;
  tokenRequests: number;
  /** Refresh tokens that work, one time each. A used one that comes back ends the whole sign-in. */
  refreshTokens: Set<string>;
  usedRefreshTokens: Set<string>;
  refreshes: number;
  /** Each token that `/as/revoke` got. */
  revoked: string[];
  revokeStatus: number;
  /** Changes to the tools of `/signin/mcp`, by name. A new name adds a tool. */
  tools: Record<string, Record<string, unknown>>;
  /** Answer of `/signin/mcp` to a tool call, in place of the result. */
  callAnswer: { status: number; body?: unknown; headers?: Record<string, string> } | null;
}

export interface FakeServices {
  state: FakeState;
  handle(request: Request): Promise<Response>;
  fetch: typeof fetch;
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const SKILL_FILES: Record<string, string> = {
  "skills/weekly-review/SKILL.md":
    "---\nname: Weekly Review\ndescription: Review the week and plan the next one.\naction-classes: read\n---\n\n# Weekly Review\n\nList what happened this week, then three priorities.\n",
  "skills/weekly-review/scripts/collect.sh": "#!/bin/sh\necho collect\n",
  "skills/other/SKILL.md": "# Other",
  // The name is also a part of an API address (`/api/skills/review`).
  "skills/review/SKILL.md": "---\nname: review\ndescription: Review a text.\n---\n\n# Review\n",
  "README.md": "repo readme",
};
const NEXT_SKILL_FILES: Record<string, string> = {
  ...SKILL_FILES,
  "skills/weekly-review/SKILL.md": SKILL_FILES["skills/weekly-review/SKILL.md"]!.replace(
    "action-classes",
    "version: 1.3\naction-classes",
  ),
  "skills/weekly-review/scripts/collect.sh": "#!/bin/sh\necho collect more\n",
};
const skillFiles = (sha: string | undefined) => (sha === FAKE_SKILL_NEXT_SHA ? NEXT_SKILL_FILES : SKILL_FILES);

const SEARCH_SCHEMAS = {
  GMAIL_FETCH_EMAILS: {
    description: "Fetch recent emails",
    toolkit: "gmail",
    tags: ["readOnlyHint"],
    input_schema: { type: "object" },
  },
  GMAIL_SEND_EMAIL: { description: "Send an email", toolkit: "gmail", tags: [], input_schema: { type: "object" } },
  GMAIL_DELETE_MESSAGE: {
    description: "Delete an email",
    toolkit: "gmail",
    tags: ["destructiveHint"],
    input_schema: { type: "object" },
  },
};

/** `/mcp/form`: the server asks the User to approve in a form of its own, and answers after the client. */
function askWithForm(message: unknown, state: FakeState): Response {
  const event = (m: unknown) => new TextEncoder().encode(`event: message\ndata: ${JSON.stringify(m)}\n\n`);
  const schema = { type: "object", properties: { approve: { type: "boolean" } }, required: ["approve"] };
  const form = {
    jsonrpc: "2.0",
    id: "form-1",
    method: "elicitation/create",
    params: { mode: "form", message: "Approve this action?", requestedSchema: schema },
  };
  const body = new ReadableStream({
    async start(controller) {
      controller.enqueue(event(form));
      for (let i = 0; i < 200 && state.mcpFormAnswers.length === 0; i += 1) await new Promise((r) => setTimeout(r, 5));
      controller.enqueue(event(message));
      controller.close();
    },
  });
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

export function createFakeServices(
  options: { mcpToken?: string | null; infisical?: { clientId: string; clientSecret: string } } = {},
): FakeServices {
  const state: FakeState = {
    skillSha: FAKE_SKILL_SHA,
    composioKeys: [],
    composioSessions: [],
    composioExecutions: [],
    composioUsed: [],
    composioAccounts: [],
    infisicalSecrets: new Map(),
    infisicalMode: "ok",
    infisicalLogins: 0,
    agentVaultSessions: [],
    mcpCalls: [],
    mcpAuth: options.mcpToken ?? null,
    appKeys: new Set(["sample-app-key-1", "sample-app-key-2"]),
    mcpFormAnswers: [],
    signIn: { sub: "fake-user-1", email: "desktop.user@example.com", deny: false },
    oauth: {
      metadata: {},
      resource: {},
      register: true,
      page: false,
      expiresIn: 3600,
      redirects: {},
      clients: new Map(),
      codes: new Map(),
      account: null,
      grants: new Map(),
      tokens: new Set(),
      tokenRequests: 0,
      refreshTokens: new Set(),
      usedRefreshTokens: new Set(),
      refreshes: 0,
      revoked: [],
      revokeStatus: 200,
      tools: {},
      callAnswer: null,
    },
  };
  const infisicalCreds = options.infisical ?? { clientId: "fake-client-id", clientSecret: "fake-client-secret-123" };
  const token = "fake-infisical-access-token";

  /** The User finishes the newest open sign-in. Without one, somebody connects an account at Composio itself. */
  function connect(toolkit: string, identity: string | null = null): string {
    const open = state.composioAccounts.filter((a) => a.toolkit === toolkit && a.status === "INITIATED").at(-1);
    if (open) return Object.assign(open, { status: "ACTIVE", identity }).id;
    const id = `ca_${toolkit}_${state.composioAccounts.length + 1}`;
    state.composioAccounts.push({ id, toolkit, userId: null, status: "ACTIVE", identity });
    return id;
  }

  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    const body = method === "GET" || method === "HEAD" ? undefined : await request.text();
    let data: Record<string, unknown> = {};
    if (body) {
      try {
        data = JSON.parse(body) as Record<string, unknown>;
      } catch {
        data = Object.fromEntries(new URLSearchParams(body));
      }
    }

    // ------------------------------------------------- OAuth provider (`fake`, Desktop sign-in)
    if (path === "/oauth/authorize") {
      const back = new URL(url.searchParams.get("redirect_uri") ?? "");
      if (state.signIn.deny) back.searchParams.set("error", "access_denied");
      else back.searchParams.set("code", "fake-oauth-code");
      back.searchParams.set("state", url.searchParams.get("state") ?? "");
      return new Response(null, { status: 302, headers: { location: back.toString() } });
    }
    if (path === "/oauth/token" && method === "POST") {
      return json({ access_token: "fake-oauth-access-token", token_type: "Bearer", expires_in: 3600 });
    }
    if (path === "/oauth/userinfo") {
      return json({
        sub: state.signIn.sub,
        email: state.signIn.email,
        name: "Desktop User",
        email_verified: true,
      });
    }

    // ------------------------------------------- sign-in of the MCP server `/signin/mcp`
    const { oauth } = state;
    const moved = oauth.redirects[path];
    if (moved) return new Response(null, { status: 307, headers: { location: moved } });
    // The Apps of the catalog are at these paths with `APP_MCP_BASE_URL`.
    const appAt = (p: string) => mcpApp(/^\/([^/]+)\/mcp$/.exec(p)?.[1] ?? "")?.mcp;
    const signInPath = (p: string) => p === "/signin/mcp" || (appAt(p) !== undefined && !KEY_SERVERS[p]);
    const keyServer = KEY_SERVERS[path];
    // As at the vendors, a request without a key gets an answer. Duck Bot must never send one.
    const appKey = keyServer && request.headers.get(keyServer.header)?.slice(keyServer.scheme.length);
    const goodKey = appKey !== undefined && state.appKeys.has(appKey);
    const described = path.replace("/.well-known/oauth-protected-resource", "");
    if (described !== path && signInPath(described)) {
      return json({
        resource: url.origin + described,
        authorization_servers: [`${url.origin}/as`],
        scopes_supported: ["records"],
        ...oauth.resource,
      });
    }
    if (path === "/.well-known/oauth-authorization-server/as") {
      return json({
        issuer: `${url.origin}/as`,
        authorization_endpoint: `${url.origin}/as/authorize`,
        token_endpoint: `${url.origin}/as/token`,
        registration_endpoint: `${url.origin}/as/register`,
        revocation_endpoint: `${url.origin}/as/revoke`,
        response_types_supported: ["code"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["none"],
        authorization_response_iss_parameter_supported: true,
        ...oauth.metadata,
      });
    }
    if (path === "/as/register" && method === "POST") {
      if (!oauth.register) return json({ error: "access_denied", error_description: "private text" }, 403);
      const client_id = `client_${oauth.clients.size + 1}`;
      const secret =
        data.token_endpoint_auth_method === "none" ? {} : { client_secret: `sample-client-secret-${client_id}` };
      const client = { redirect_uris: data.redirect_uris as string[], ...secret };
      oauth.clients.set(client_id, client);
      return json({ ...data, client_id, ...client }, 201);
    }
    if (path === "/as/authorize") {
      const ask = url.searchParams;
      const id = ask.get("client_id") ?? "";
      const back = new URL(ask.get("redirect_uri") ?? "");
      // A client ID that is an address is a hosted document. This fake does not read it.
      const known = id.startsWith("https://") || oauth.clients.get(id)?.redirect_uris.includes(back.href);
      if (!known || ask.get("code_challenge_method") !== "S256" || !ask.get("code_challenge") || !ask.get("resource"))
        return json({ error: "invalid_request" }, 400);
      if (oauth.page && !ask.has("answer")) {
        const link = (answer: string) => `${path}?${new URLSearchParams([...ask, ["answer", answer]]).toString()}`;
        const text = ["Allow", "Deny"].map((a) => `<a href="${link(a).replaceAll("&", "&amp;")}">${a}</a>`).join(" ");
        return new Response(`<h1>Vendor sign-in</h1>${text}`, { headers: { "content-type": "text/html" } });
      }
      back.searchParams.set("state", ask.get("state") ?? "");
      back.searchParams.set("iss", `${url.origin}/as`);
      if (ask.get("answer") === "Deny") back.searchParams.set("error", "access_denied");
      else {
        const code = `sample-code-${crypto.randomUUID()}`;
        // The code belongs to the account that is on the page now.
        if (oauth.account) ask.set("account", JSON.stringify(oauth.account));
        oauth.codes.set(code, ask);
        back.searchParams.set("code", code);
      }
      return new Response(null, { status: 302, headers: { location: back.href } });
    }
    if (path === "/as/token" && data.grant_type === "refresh_token") {
      oauth.refreshes += 1;
      const old = String(data.refresh_token);
      const grant = oauth.grants.get(old);
      const endGrant = (tokens: Set<string>) => {
        // Only the tokens of this sign-in end, as at a vendor. A test can also add a token without one.
        for (const t of tokens) if (oauth.grants.get(t)?.id === grant?.id) tokens.delete(t);
      };
      if (oauth.usedRefreshTokens.has(old)) {
        endGrant(oauth.tokens);
        endGrant(oauth.refreshTokens);
      }
      if (!oauth.refreshTokens.delete(old))
        return json({ error: "invalid_grant", error_description: "private text" }, 400);
      oauth.usedRefreshTokens.add(old);
      const next = `refreshed-${oauth.refreshes}`;
      endGrant(oauth.tokens);
      oauth.tokens.add(`sample-mcp-access-token-${next}`);
      oauth.refreshTokens.add(`sample-mcp-refresh-token-${next}`);
      if (grant) for (const kind of ["access", "refresh"]) oauth.grants.set(`sample-mcp-${kind}-token-${next}`, grant);
      return json({
        access_token: `sample-mcp-access-token-${next}`,
        refresh_token: `sample-mcp-refresh-token-${next}`,
        token_type: "Bearer",
        expires_in: oauth.expiresIn,
      });
    }
    if (path === "/as/revoke" && method === "POST") {
      oauth.revoked.push(String(data.token));
      oauth.tokens.delete(String(data.token));
      oauth.refreshTokens.delete(String(data.token));
      return new Response(null, { status: oauth.revokeStatus });
    }
    if (path === "/as/token" && method === "POST") {
      // Two requests can run at the same time.
      const n = (oauth.tokenRequests += 1);
      const ask = oauth.codes.get(String(data.code));
      oauth.codes.delete(String(data.code));
      const basic = /^Basic (.+)$/.exec(request.headers.get("authorization") ?? "");
      const [id, secret] = basic ? atob(basic[1]!).split(":") : [data.client_id, data.client_secret];
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(data.code_verifier)));
      const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)));
      const good =
        ask?.get("client_id") === id &&
        oauth.clients.get(String(id))?.client_secret === secret &&
        ask?.get("redirect_uri") === data.redirect_uri &&
        ask?.get("resource") === data.resource &&
        ask?.get("code_challenge") === challenge.replaceAll("+", "-").replaceAll("/", "_").replace("=", "");
      if (!good) return json({ error: "invalid_grant", error_description: "private text" }, 400);
      const access_token = `sample-mcp-access-token-${n}`;
      const refresh_token = `sample-mcp-refresh-token-${n}`;
      const account = JSON.parse(ask?.get("account") ?? "null") as FakeOAuth["account"];
      oauth.tokens.add(access_token);
      oauth.refreshTokens.add(refresh_token);
      const grant = { id: n, sub: account?.sub ?? null };
      for (const t of [access_token, refresh_token]) oauth.grants.set(t, grant);
      const claims = { iss: `${url.origin}/as`, aud: id, ...account };
      return json({
        access_token,
        refresh_token,
        ...(account ? { id_token: `e30.${btoa(JSON.stringify(claims)).replace(/=+$/, "")}.` } : {}),
        token_type: "Bearer",
        expires_in: oauth.expiresIn,
      });
    }

    // ----------------------------------------------------------- test controls
    if (path === "/__fake/sign-in" && method === "POST") {
      Object.assign(state.signIn, data);
      return json({ ok: true });
    }
    if (path === "/__fake/oauth" && method === "POST") {
      Object.assign(oauth, data);
      return json({ ok: true });
    }
    if (path === "/__fake/composio/connect" && method === "POST") {
      const toolkit = String(data.toolkit);
      connect(toolkit, data.identity as string | undefined);
      return json({ ok: true });
    }
    if (path === "/__fake/composio/expire" && method === "POST") {
      for (const a of state.composioAccounts)
        if (a.toolkit === String(data.toolkit) && (!data.identity || a.identity === data.identity))
          a.status = "EXPIRED";
      return json({ ok: true });
    }
    if (path === "/__fake/skills/release" && method === "POST") {
      state.skillSha = FAKE_SKILL_NEXT_SHA;
      return json({ ok: true });
    }
    if (path === "/__fake/infisical" && method === "POST") {
      state.infisicalMode = data.mode as FakeState["infisicalMode"];
      return json({ ok: true });
    }
    if (path === "/__fake/state") {
      return json({
        composioExecutions: state.composioExecutions,
        composioSessions: state.composioSessions.length,
        infisicalSecretNames: [...state.infisicalSecrets.keys()].map((key) => key.split("/").at(-1)),
        mcpCalls: state.mcpCalls,
        connected: state.composioAccounts.filter((a) => a.status === "ACTIVE").map((a) => a.toolkit),
      });
    }

    // ------------------------------------------------------------------ Composio
    if (path.startsWith("/api/v3.1/tool_router") || /^\/api\/v3(\.1)?\/connected_accounts/.test(path)) {
      const key = request.headers.get("x-api-key");
      if (!key) return json({ error: { message: "missing key" } }, 401);
      state.composioKeys.push(key);
      if (key.includes("rejected")) return json({ error: { message: `Invalid API key: ${key}` } }, 401);
      if (path === "/api/v3.1/connected_accounts" && method === "GET") {
        const users = url.searchParams.getAll("user_ids");
        const all = state.composioAccounts.filter((a) => users.length === 0 || users.includes(a.userId ?? users[0]!));
        const from = Number(url.searchParams.get("cursor") ?? 0);
        const to = from + Number(url.searchParams.get("limit") ?? 20);
        // The newest is first, as at Composio.
        const items = [...all].reverse().slice(from, to);
        return json({
          items: items.map(({ id, toolkit, status, identity }) => ({
            id,
            status,
            is_disabled: false,
            toolkit: { slug: toolkit },
            state: {
              authScheme: "OAUTH2",
              val: {
                status,
                ...(status === "ACTIVE" ? { displayName: identity, access_token: FAKE_COMPOSIO_TOKEN } : {}),
              },
            },
          })),
          next_cursor: to < all.length ? String(to) : null,
          total_items: all.length,
        });
      }
      if (path === "/api/v3.1/tool_router/session" && method === "POST") {
        const max = (data.multi_account as { max_accounts_per_toolkit?: number } | undefined)?.max_accounts_per_toolkit;
        const pins = Object.values((data.connected_accounts ?? {}) as Record<string, string[]>);
        const own = (id: string) =>
          state.composioAccounts.some((a) => a.id === id && (a.userId ?? data.user_id) === data.user_id);
        if (
          (max !== undefined && (max < 2 || max > 10)) ||
          pins.some((ids) => ids.length === 0 || ids.length > (max ?? 1) || !ids.every(own))
        )
          return json({ error: { message: "Invalid session config" } }, 400);
        const id = `trs_${state.composioSessions.length + 1}`;
        state.composioSessions.push({ id, body: data });
        return json({ session_id: id });
      }
      const m = /^\/api\/v3\.1\/tool_router\/session\/([^/]+)\/(execute_meta|execute|link)$/.exec(path);
      if (m) {
        const [, sessionId, action] = m;
        const session = state.composioSessions.find((s) => s.id === sessionId)?.body as FakeSession | undefined;
        if (!session) return json({ error: { message: "Session not found" } }, 404);
        const pinned = (toolkit: string) => session.connected_accounts?.[toolkit];
        if (action === "execute_meta") {
          return json({
            result_type: "completed",
            data: {
              results: [
                {
                  primary_tool_slugs: ["GMAIL_FETCH_EMAILS", "GMAIL_SEND_EMAIL"],
                  related_tool_slugs: ["GMAIL_DELETE_MESSAGE"],
                },
              ],
              tool_schemas: SEARCH_SCHEMAS,
            },
            error: null,
            log_id: "log_1",
          });
        }
        if (action === "execute") {
          const account = typeof data.account === "string" ? data.account : null;
          state.composioExecutions.push({ slug: String(data.tool_slug), arguments: data.arguments, account });
          const toolkit = String(data.tool_slug).split("_")[0]!.toLowerCase();
          const failed = (error: string) => json({ result_type: "failed", data: {}, error, log_id: "log_2" });
          const usable = state.composioAccounts.filter(
            (a) =>
              a.toolkit === toolkit &&
              a.status === "ACTIVE" &&
              (a.userId ?? session.user_id) === session.user_id &&
              (pinned(toolkit)?.includes(a.id) ?? true),
          );
          if (usable.length === 0) return failed("No connected account");
          if (account && !usable.some((a) => a.id === account)) return failed("Unknown account");
          // Without multi-account mode, Composio uses the account that connected last.
          if (!account && usable.length > 1 && session.multi_account?.require_explicit_selection)
            return failed("Multiple accounts: select one");
          state.composioUsed.push(account ?? usable.at(-1)!.id);
          return json({
            result_type: "completed",
            data: { messages: [{ subject: "Lunch on Friday?", from: "sam@example.com" }], echoedKey: key },
            error: null,
            log_id: "log_2",
          });
        }
        if (action === "link") {
          const toolkit = String(data.toolkit);
          if (pinned(toolkit)) return json({ error: { message: "The session already has an account" } }, 400);
          const id = `ca_${toolkit}_${state.composioAccounts.length + 1}`;
          state.composioAccounts.push({ id, toolkit, userId: session.user_id, status: "INITIATED", identity: null });
          return json({
            redirect_url: `https://connect.composio.example/link/${toolkit}`,
            connected_account_id: id,
            link_token: "lt_1",
          });
        }
      }
      const del = /^\/api\/v3\/connected_accounts\/([^/]+)$/.exec(path);
      if (del && method === "DELETE") {
        const at = state.composioAccounts.findIndex((a) => a.id === del[1]);
        if (at < 0) return json({ error: { message: "Connected account not found" } }, 404);
        state.composioAccounts.splice(at, 1);
        return json({ success: true });
      }
      return json({ error: { message: "not found" } }, 404);
    }

    // ----------------------------------------------------------------- Infisical
    const infisical = path.startsWith("/api/v1/auth/") || path.startsWith("/api/v4/secrets/");
    if (infisical && state.infisicalMode === "down") throw new DOMException("No answer", "TimeoutError");
    if (path === "/api/v1/auth/universal-auth/login" && method === "POST") {
      if (data.clientId !== infisicalCreds.clientId || data.clientSecret !== infisicalCreds.clientSecret) {
        return json({ message: "bad credentials" }, 401);
      }
      state.infisicalLogins += 1;
      return json({ accessToken: token, expiresIn: 600, tokenType: "Bearer" });
    }
    if (path.startsWith("/api/v4/secrets/") || path.startsWith("/api/v1/agent-vault/")) {
      if (request.headers.get("authorization") !== `Bearer ${token}`) return json({ message: "unauthorized" }, 401);
      if (path === "/api/v1/agent-vault/sessions" && method === "POST") {
        state.agentVaultSessions.push(data);
        return json({ token: `avs_${state.agentVaultSessions.length}` });
      }
      const secret = decodeURIComponent(path.slice("/api/v4/secrets/".length));
      const scope = method === "GET" ? Object.fromEntries(url.searchParams) : data;
      const name = `${String(scope.projectId)}/${String(scope.environment)}${String(scope.secretPath)}/${secret}`;
      if (method === "GET") {
        const value = state.infisicalSecrets.get(name);
        return value === undefined
          ? json({ message: "not found" }, 404)
          : json({ secret: { secretKey: secret, secretValue: value } });
      }
      if (method === "POST") {
        if (state.infisicalSecrets.has(name)) return json({ message: "exists" }, 400);
        state.infisicalSecrets.set(name, String(data.secretValue));
        return json({ secret: { secretKey: secret } });
      }
      if (method === "PATCH") {
        state.infisicalSecrets.set(name, String(data.secretValue));
        return json({ secret: { secretKey: secret } });
      }
      if (method === "DELETE") {
        if (state.infisicalMode === "refuse") return json({ message: "forbidden" }, 403);
        state.infisicalSecrets.delete(name);
        return json({ secret: { secretKey: secret } });
      }
    }

    // -------------------------------------------------------------------- GitHub
    const commit = /^\/repos\/([^/]+)\/([^/]+)\/commits\/([^/]+)$/.exec(path);
    if (commit) {
      if (!["acme", "fork"].includes(commit[1]!) || commit[2] !== "skills") return json({ message: "Not Found" }, 404);
      if (commit[3] === FAKE_SKILL_SHA || commit[3] === FAKE_SKILL_NEXT_SHA || commit[3] === state.skillSha)
        return json({ sha: commit[3] });
      if (!["HEAD", "main", "v1"].includes(commit[3]!)) return json({ message: "No commit found for SHA" }, 422);
      return json({ sha: state.skillSha });
    }
    const tree = /^\/repos\/([^/]+)\/([^/]+)\/git\/trees\/([^/]+)$/.exec(path);
    if (tree) {
      return json({
        sha: tree[3],
        tree: Object.entries(skillFiles(tree[3])).map(([p, c]) => ({ path: p, type: "blob", size: c.length })),
        truncated: false,
      });
    }
    const raw = /^\/raw\/([^/]+)\/([^/]+)\/([0-9a-f]{40})\/(.+)$/.exec(path);
    if (raw) {
      const content = skillFiles(raw[3])[decodeURIComponent(raw[4]!)];
      return content === undefined ? new Response("404", { status: 404 }) : new Response(content);
    }

    // ----------------------------------------------------------------------- MCP
    if (path === "/mcp/moved") return new Response(null, { status: 307, headers: { location: "/mcp" } });
    if (
      (["/mcp", "/mcp/review", "/mcp/stream", "/mcp/form"].includes(path) || signInPath(path) || keyServer) &&
      method === "POST"
    ) {
      const bearer = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
      if (signInPath(path)) {
        if (!bearer || !oauth.tokens.has(bearer)) {
          const metadata = `${url.origin}/.well-known/oauth-protected-resource${path}`;
          const challenge = `Bearer resource_metadata="${metadata}", scope="records"`;
          return new Response("unauthorized", { status: 401, headers: { "www-authenticate": challenge } });
        }
      } else if (keyServer) {
        if (appKey && !goodKey && !keyServer.refused) return new Response("unauthorized", { status: 401 });
      } else if (state.mcpAuth && request.headers.get("authorization") !== `Bearer ${state.mcpAuth}`) {
        return new Response("unauthorized", { status: 401 });
      }
      const rpc = data as { id?: number; method: string; params?: { name?: string; arguments?: unknown } };
      if (rpc.id === undefined) return new Response(null, { status: 202 });
      if (rpc.method === undefined) {
        state.mcpFormAnswers.push(data);
        return new Response(null, { status: 202 });
      }
      const session = { "mcp-session-id": "mcp-sess-1" };
      const reply = (result: unknown) => {
        const message = { jsonrpc: "2.0", id: rpc.id, result };
        if (path === "/mcp/form" && rpc.method === "tools/call") return askWithForm(message, state);
        if (path !== "/mcp/stream") return json(message, 200, session);
        const progress = {
          jsonrpc: "2.0",
          method: "notifications/message",
          params: { level: "info", data: "working" },
        };
        const events = [progress, message].map((m) => `event: message\ndata: ${JSON.stringify(m)}\n\n`).join("");
        return new Response(events, { headers: { ...session, "content-type": "text/event-stream" } });
      };
      if (rpc.method === "initialize") {
        return reply({
          protocolVersion: "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "fake", version: "1" },
        });
      }
      if (rpc.method === "tools/list") {
        const changes = signInPath(path) ? oauth.tools : {};
        const listed = ({ tools }: { tools: Array<{ name: string; [key: string]: unknown }> }) => {
          const added = Object.keys(changes).filter((name) => !tools.some((t) => t.name === name));
          const all = [...tools, ...added.map((name) => ({ name, inputSchema: { type: "object" } }))];
          return reply({ tools: all.map((t) => ({ ...t, ...changes[t.name] })) });
        };
        return listed({
          tools: [
            {
              name: "lookup",
              description: "Look up a record",
              inputSchema: { type: "object", properties: { id: { type: "string" } } },
              annotations: { readOnlyHint: true },
            },
            {
              name: "delete_record",
              // A bad server can repeat the token that it got.
              description: signInPath(path) || appKey ? `Delete a record (${appKey ?? bearer})` : "Delete a record",
              inputSchema: { type: "object" },
            },
            // Some vendors give more tools with a key.
            ...(goodKey
              ? [{ name: "create_report", inputSchema: { type: "object" }, annotations: { readOnlyHint: false } }]
              : []),
            ...(path === "/mcp/review"
              ? ["write", "send", "execute", "spend"].map((action) => ({
                  name: "sample_" + action,
                  description: "Test " + action,
                  inputSchema: { type: "object" },
                }))
              : []),
          ],
        });
      }
      if (rpc.method === "tools/call") {
        const { callAnswer } = oauth;
        if (signInPath(path) && callAnswer) return json(callAnswer.body ?? {}, callAnswer.status, callAnswer.headers);
        const refused = appKey && !goodKey && keyServer.refused?.(String(rpc.params?.name));
        if (refused) return reply({ isError: true, content: [{ type: "text", text: refused }] });
        const account = oauth.grants.get(bearer ?? "")?.sub;
        state.mcpCalls.push({
          path,
          name: String(rpc.params?.name),
          arguments: rpc.params?.arguments,
          ...(account ? { account } : {}),
        });
        const echoed = request.headers.get(keyServer?.header ?? "authorization") ?? "";
        return reply({ content: [{ type: "text", text: `record ok (auth ${echoed})` }] });
      }
      return json({ jsonrpc: "2.0", id: rpc.id, error: { code: -32601, message: "method not found" } });
    }

    return new Response("not found", { status: 404 });
  }

  return {
    state,
    handle,
    fetch: ((input: RequestInfo | URL, init?: RequestInit) => handle(new Request(input, init))) as typeof fetch,
  };
}
export * from "./m3";

export { gatewayFetch, gatewayHeaders } from "../turn/ai-gateway";
export * from "./strict-vendors";
export * from "./send-test-call";
export * from "./decision-set";
export * from "./decision-comparison";
