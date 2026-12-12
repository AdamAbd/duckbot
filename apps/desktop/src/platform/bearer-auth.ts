import type { AuthStrategy } from "@duckbot/data";
import type { TokenStore } from "./types";

/**
 * Bearer `AuthStrategy` for `createApiClient` backed by a `TokenStore` (OS Keychain).
 * The token is read from the store once and cached in memory, so each request does not
 * cross the IPC boundary. Sign-in, sign-up, and sign-out update both.
 */
export class KeychainError extends Error {}

export type BearerAuth = Extract<AuthStrategy, { kind: "bearer" }> & {
  hasSession: () => boolean;
  onToken: (token: string | null) => Promise<void>;
};

export function createBearerAuth(store: TokenStore): BearerAuth {
  let cached: string | null | undefined;
  // Keep Keychain operations in order. A failed operation must not block a retry.
  let pending = Promise.resolve();
  function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = pending.then(operation);
    pending = result.then(
      () => undefined,
      () => {
        cached = undefined;
      },
    );
    return result.catch(() => {
      throw new KeychainError("Keychain access denied");
    });
  }

  return {
    kind: "bearer",
    hasSession: () => Boolean(cached),
    getToken() {
      return enqueue(async () => {
        if (cached === undefined) cached = await store.getToken();
        return cached;
      });
    },
    onToken(token: string | null) {
      return enqueue(async () => {
        if (token === null) await store.clearToken();
        else await store.setToken(token);
        cached = token;
      });
    },
  };
}
