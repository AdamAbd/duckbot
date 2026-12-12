import type { AuthStrategy } from "@duckbot/data";
import type { TokenStore } from "./types";

/**
 * Bearer `AuthStrategy` for `createApiClient` backed by a `TokenStore` (OS Keychain).
 * The token is read from the store once and cached in memory, so each request does not
 * cross the IPC boundary. Sign-in, sign-up, and sign-out update both.
 */
export type BearerAuth = Extract<AuthStrategy, { kind: "bearer" }> & {
  onToken: (token: string | null) => Promise<void>;
};

export function createBearerAuth(store: TokenStore): BearerAuth {
  let cached: string | null | undefined;
  return {
    kind: "bearer",
    async getToken() {
      if (cached === undefined) cached = await store.getToken();
      return cached;
    },
    async onToken(token: string | null) {
      cached = token;
      if (token) await store.setToken(token);
      else await store.clearToken();
    },
  };
}
