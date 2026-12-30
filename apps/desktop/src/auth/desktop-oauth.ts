import { MCP_CALLBACK_PATH } from "@duckbot/data";

/**
 * Desktop OAuth (Google, GitHub) through the system browser and a `duckbot://` deep link.
 *
 * 1. The sign-in screen (`@duckbot/features`) opens `<api>/api/auth/desktop/start?provider=&state=`
 *    with `platform.openExternal`. The Desktop platform remembers that `state` (`OAuthStates`).
 * 2. The server runs Better Auth social sign-in in the browser, then redirects to
 *    `duckbot://auth/callback?code=<single-use>&state=<same>` (or `?error=&state=`).
 * 3. The app accepts the link only for a state it opened, once, and exchanges `code` at
 *    `POST /api/auth/desktop/exchange` for a bearer token (`set-auth-token`) that goes to the Keychain.
 *
 * The token never travels in the deep link, because another app can register the same URL scheme.
 */

export const DESKTOP_AUTH_START_PATH = "/api/auth/desktop/start";
/** A state is good for 10 minutes (the server code lives 60 s after the browser finishes). */
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export type AuthCallback = { kind: "code"; code: string; state: string } | { kind: "error"; state: string };

/** Parse `duckbot://auth/callback?code=&state=` (or `?error=&state=`). `null` for any other link. */
export function parseAuthCallback(link: string): AuthCallback | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  // WebKit parses `duckbot://auth/callback` as host `auth`, path `/callback`.
  if (url.protocol !== "duckbot:" || `${url.host}${url.pathname}` !== "auth/callback") return null;
  const state = url.searchParams.get("state");
  if (!state || !/^[A-Za-z0-9_-]{8,256}$/.test(state)) return null;
  const code = url.searchParams.get("code");
  if (code && /^[A-Za-z0-9_-]{16,256}$/.test(code)) return { kind: "code", code, state };
  if (!code && url.searchParams.get("error")) return { kind: "error", state };
  return null;
}

/** OAuth states the app opened in the system browser. Each one is accepted once. */
export class OAuthStates {
  private readonly states = new Map<string, number>();
  private mcp?: { state: string; expires: number };
  constructor(
    private readonly apiBaseUrl: string,
    private readonly now: () => number = Date.now,
  ) {}

  /** Only an MCP sign-in can register a vendor URL. Its redirect must return to this server. */
  rememberMcp(link: string): string | undefined {
    const params = new URL(link).searchParams;
    const state = params.get("state");
    if (!state?.startsWith("app.") || params.get("redirect_uri") !== new URL(MCP_CALLBACK_PATH, this.apiBaseUrl).href)
      return;
    this.mcp = { state, expires: this.now() + OAUTH_STATE_TTL_MS };
    return state;
  }

  consumeMcp(state: string): boolean {
    if (this.mcp?.state !== state) return false;
    const { expires } = this.mcp;
    this.mcp = undefined;
    return expires > this.now();
  }

  /** Record the state of a `<api>/api/auth/desktop/start` URL. Other URLs are ignored. */
  remember(link: string): void {
    let url: URL;
    try {
      url = new URL(link);
    } catch {
      return;
    }
    if (url.origin !== new URL(this.apiBaseUrl).origin || url.pathname !== DESKTOP_AUTH_START_PATH) return;
    const state = url.searchParams.get("state");
    if (state) {
      this.states.clear();
      this.states.set(state, this.now() + OAUTH_STATE_TTL_MS);
    }
  }

  /** True once for a state that this app opened and that has not expired. */
  consume(state: string): boolean {
    const expires = this.states.get(state);
    this.states.delete(state);
    return expires !== undefined && expires > this.now();
  }
}
