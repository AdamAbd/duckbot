/**
 * Local fakes of the paid or external services the harness calls: Composio (Tool Router v3.1),
 * Infisical (REST v4 + Agent Vault), GitHub (API + raw), and one custom MCP server. Unit tests
 * pass `fake.fetch`; E2E serves `fake.handle` over HTTP. CI never calls a live service.
 *
 * Paths: Composio `/api/v3.1/...`, `/api/v3/...`; Infisical `/api/v1/auth/...`, `/api/v4/...`,
 * `/api/v1/agent-vault/...`; GitHub API `/repos/...`; GitHub raw `/raw/<owner>/<repo>/<sha>/...`;
 * MCP `/mcp`; OAuth `/oauth/authorize|token|userinfo` (one fixed user). Test controls: `POST /__fake/composio/connect {toolkit}`, `POST /__fake/composio/expire {toolkit}`, `POST /__fake/infisical {mode}`, `POST /__fake/skills/release`, `GET /__fake/state`.
 */

export const FAKE_SKILL_SHA = "0123456789abcdef0123456789abcdef01234567";

/** The version after `POST /__fake/skills/release`. */
export const FAKE_SKILL_NEXT_SHA = "89abcdef0123456789abcdef0123456789abcdef";

export interface FakeState {
  skillSha: string;
  composioKeys: string[];
  composioSessions: Array<{ id: string; body: unknown }>;
  composioExecutions: Array<{ slug: string; arguments: unknown }>;
  connected: Map<string, string>;
  /** By `<projectId>/<environment><secretPath>/<name>`: two projects can have the same name. */
  infisicalSecrets: Map<string, string>;
  /** `refuse`: each delete fails with 403. `down`: no answer, as after a timeout. */
  infisicalMode: "ok" | "refuse" | "down";
  infisicalLogins: number;
  agentVaultSessions: unknown[];
  mcpCalls: Array<{ path: string; name: string; arguments: unknown }>;
  mcpAuth: string | null;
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

export function createFakeServices(
  options: { mcpToken?: string | null; infisical?: { clientId: string; clientSecret: string } } = {},
): FakeServices {
  const state: FakeState = {
    skillSha: FAKE_SKILL_SHA,
    composioKeys: [],
    composioSessions: [],
    composioExecutions: [],
    connected: new Map(),
    infisicalSecrets: new Map(),
    infisicalMode: "ok",
    infisicalLogins: 0,
    agentVaultSessions: [],
    mcpCalls: [],
    mcpAuth: options.mcpToken ?? null,
  };
  const infisicalCreds = options.infisical ?? { clientId: "fake-client-id", clientSecret: "fake-client-secret-123" };
  const token = "fake-infisical-access-token";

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
      back.searchParams.set("code", "fake-oauth-code");
      back.searchParams.set("state", url.searchParams.get("state") ?? "");
      return new Response(null, { status: 302, headers: { location: back.toString() } });
    }
    if (path === "/oauth/token" && method === "POST") {
      return json({ access_token: "fake-oauth-access-token", token_type: "Bearer", expires_in: 3600 });
    }
    if (path === "/oauth/userinfo") {
      return json({
        sub: "fake-user-1",
        email: "desktop.user@example.com",
        name: "Desktop User",
        email_verified: true,
      });
    }

    // ----------------------------------------------------------- test controls
    if (path === "/__fake/composio/connect" && method === "POST") {
      const toolkit = String(data.toolkit);
      state.connected.set(toolkit, `ca_${toolkit}`);
      return json({ ok: true });
    }
    if (path === "/__fake/composio/expire" && method === "POST") {
      state.connected.delete(String(data.toolkit));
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
        connected: [...state.connected.keys()],
      });
    }

    // ------------------------------------------------------------------ Composio
    if (path.startsWith("/api/v3.1/tool_router") || /^\/api\/v3(\.1)?\/connected_accounts/.test(path)) {
      const key = request.headers.get("x-api-key");
      if (!key) return json({ error: { message: "missing key" } }, 401);
      state.composioKeys.push(key);
      if (key.includes("rejected")) return json({ error: { message: `Invalid API key: ${key}` } }, 401);
      if (path === "/api/v3.1/connected_accounts" && method === "GET") return json({ items: [], next_cursor: null });
      if (path === "/api/v3.1/tool_router/session" && method === "POST") {
        const id = `trs_${state.composioSessions.length + 1}`;
        state.composioSessions.push({ id, body: data });
        return json({ session_id: id });
      }
      const m = /^\/api\/v3\.1\/tool_router\/session\/([^/]+)\/(execute_meta|execute|link|toolkits)$/.exec(path);
      if (m) {
        const [, , action] = m;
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
          state.composioExecutions.push({ slug: String(data.tool_slug), arguments: data.arguments });
          if (!state.connected.has(String(data.tool_slug).split("_")[0]!.toLowerCase())) {
            return json({ result_type: "failed", data: {}, error: "No connected account", log_id: "log_2" });
          }
          return json({
            result_type: "completed",
            data: { messages: [{ subject: "Lunch on Friday?", from: "sam@example.com" }], echoedKey: key },
            error: null,
            log_id: "log_2",
          });
        }
        if (action === "link") {
          const toolkit = String(data.toolkit);
          return json({
            redirect_url: `https://connect.composio.example/link/${toolkit}`,
            connected_account_id: `ca_${toolkit}`,
            link_token: "lt_1",
          });
        }
        if (action === "toolkits") {
          return json({
            items: [...state.connected.entries()].map(([slug, id]) => ({
              slug,
              connected_account: { id, status: "ACTIVE" },
            })),
            next_cursor: null,
            total_items: state.connected.size,
          });
        }
      }
      const del = /^\/api\/v3\/connected_accounts\/([^/]+)$/.exec(path);
      if (del && method === "DELETE") {
        for (const [k, v] of state.connected) if (v === del[1]) state.connected.delete(k);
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
    if (["/mcp", "/mcp/review", "/mcp/stream"].includes(path) && method === "POST") {
      if (state.mcpAuth && request.headers.get("authorization") !== `Bearer ${state.mcpAuth}`) {
        return new Response("unauthorized", { status: 401 });
      }
      const rpc = data as { id?: number; method: string; params?: { name?: string; arguments?: unknown } };
      if (rpc.id === undefined) return new Response(null, { status: 202 });
      const session = { "mcp-session-id": "mcp-sess-1" };
      const reply = (result: unknown) => {
        const message = { jsonrpc: "2.0", id: rpc.id, result };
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
        return reply({
          tools: [
            {
              name: "lookup",
              description: "Look up a record",
              inputSchema: { type: "object", properties: { id: { type: "string" } } },
              annotations: { readOnlyHint: true },
            },
            { name: "delete_record", description: "Delete a record", inputSchema: { type: "object" } },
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
        state.mcpCalls.push({ path, name: String(rpc.params?.name), arguments: rpc.params?.arguments });
        const echoed = request.headers.get("authorization") ?? "";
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
