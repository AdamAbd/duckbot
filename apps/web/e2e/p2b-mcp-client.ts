import { signedOAuthQuery, type ApiClient } from "@duckbot/data";
import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  type OAuthClientMetadata,
  type OAuthClientProvider,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
} from "@modelcontextprotocol/client";
import { expect } from "vite-plus/test";

/**
 * A test MCP client for the M7 Control Plane: the official `@modelcontextprotocol/client` SDK
 * (not a vendor CLI) with an in-memory OAuth provider. It discovers the authorization server from
 * the protected resource metadata, registers itself (Dynamic Client Registration), and runs the
 * authorization code flow with PKCE. The "browser" step is a callback the test supplies: it gets
 * the authorization URL and returns the redirect URL with the code.
 */

export const REDIRECT_URL = "http://127.0.0.1:47123/callback";

class MemoryOAuthProvider implements OAuthClientProvider {
  info: StoredOAuthClientInformation | undefined;
  saved: StoredOAuthTokens | undefined;
  verifier = "";
  authorizationUrl: URL | null = null;

  constructor(
    private readonly name: string,
    private readonly scope: string,
  ) {}

  get redirectUrl(): string {
    return REDIRECT_URL;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: this.name,
      redirect_uris: [REDIRECT_URL],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: this.scope,
    };
  }

  clientInformation() {
    return this.info;
  }
  saveClientInformation(info: StoredOAuthClientInformation) {
    this.info = info;
  }
  tokens() {
    return this.saved;
  }
  saveTokens(tokens: StoredOAuthTokens) {
    this.saved = tokens;
  }
  redirectToAuthorization(url: URL) {
    this.authorizationUrl = url;
  }
  saveCodeVerifier(v: string) {
    this.verifier = v;
  }
  codeVerifier() {
    return this.verifier;
  }
}

export interface ConnectedAgent {
  client: Client;
  provider: MemoryOAuthProvider;
  /** Text of one tool result, parsed as JSON when it is JSON. */
  call: (name: string, args?: Record<string, unknown>) => Promise<{ isError: boolean; value: unknown }>;
  tools: () => Promise<string[]>;
  close: () => Promise<void>;
}

/**
 * Connect an agent: the first connect gets 401, the SDK discovers and registers, then `authorize`
 * plays the User in the browser (sign-in session, consent) and returns the callback URL.
 */
export async function connectAgent(options: {
  mcpUrl: string;
  name: string;
  scope: string;
  authorize: (authorizationUrl: URL) => Promise<string>;
}): Promise<ConnectedAgent> {
  const provider = new MemoryOAuthProvider(options.name, options.scope);
  const url = new URL(options.mcpUrl);
  const first = new StreamableHTTPClientTransport(url, { authProvider: provider });
  const client = new Client({ name: options.name, version: "1.0.0" });
  try {
    await client.connect(first);
    throw new Error("Expected the first connect to need authorization");
  } catch (error) {
    if (!(error instanceof UnauthorizedError) && !provider.authorizationUrl) throw error;
  }
  if (!provider.authorizationUrl) throw new Error("The SDK did not start authorization");
  const callback = new URL(await options.authorize(provider.authorizationUrl));
  await first.finishAuth(callback.searchParams);
  await first.close().catch(() => undefined);

  const transport = new StreamableHTTPClientTransport(url, { authProvider: provider });
  const connected = new Client({ name: options.name, version: "1.0.0" });
  await connected.connect(transport);
  return {
    client: connected,
    provider,
    call: async (name, args = {}) => {
      const result = (await connected.callTool({ name, arguments: args })) as {
        isError?: boolean;
        content?: Array<{ type: string; text?: string }>;
      };
      const text = result.content?.find((c) => c.type === "text")?.text ?? "";
      let value: unknown = text;
      try {
        value = JSON.parse(text);
      } catch {
        // plain text
      }
      return { isError: !!result.isError, value };
    },
    tools: async () => (await connected.listTools()).tools.map((t) => t.name),
    close: () => connected.close(),
  };
}

/**
 * The User's browser step: open the authorization URL with the signed-in session, follow the
 * redirect to the consent screen, press Allow (or Deny). Returns the redirect with the code.
 */
export async function approveAgent(
  { webUrl, api, token }: { webUrl: string; api: ApiClient; token: string },
  authorizationUrl: URL,
  accept = true,
  scope?: string,
): Promise<string> {
  const res = await fetch(authorizationUrl, {
    headers: { authorization: `Bearer ${token}`, origin: webUrl },
    redirect: "manual",
  });
  // A browser gets a 302; a fetch with a session gets Better Auth's `{ redirect, url }` JSON.
  const location = res.headers.get("location") ?? (res.ok ? ((await res.json()) as { url?: string }).url : undefined);
  if (!location) throw new Error(`authorize did not redirect (${res.status}): ${await res.text()}`);
  const consent = new URL(location, webUrl);
  expect(consent.pathname).toBe("/oauth/consent");
  const info = await api.consentInfo({
    client_id: consent.searchParams.get("client_id")!,
    scope: consent.searchParams.get("scope") ?? undefined,
  });
  expect(info.scopes.length).toBeGreaterThan(0);
  const oauthQuery = signedOAuthQuery(consent.search);
  if (!oauthQuery) throw new Error(`no signed query in ${consent.search}`);
  const { url } = await api.decideConsent({ accept, oauthQuery, ...(scope ? { scope } : {}) });
  if (!url) throw new Error("the agent has no safe address");
  return url;
}

/** The status of one `/mcp` request with this access token. */
export async function mcpStatusOf(webUrl: string, accessToken: string): Promise<number> {
  const res = await fetch(`${webUrl}/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  return res.status;
}

export async function refreshAgent(webUrl: string, agent: ConnectedAgent, refreshToken: string) {
  const res = await fetch(`${webUrl}/api/auth/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: agent.provider.info!.client_id,
      resource: `${webUrl}/mcp`,
    }),
  });
  return { status: res.status, body: (await res.json()) as Record<string, string | undefined> };
}
