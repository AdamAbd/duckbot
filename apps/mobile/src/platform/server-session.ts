import { serverAddress, type TokenStore } from "@duckbot/data";
import * as SecureStore from "expo-secure-store";
import { randomId } from "./random-id";
import { API_URL } from "./config";
import { createSecureTokenStore, TOKEN_KEY } from "./token-store";

const key = "duckbot.server";
type Selection = { origin: string; scope: string; since: number };

function fresh(origin: string): Selection {
  return { origin: origin === API_URL ? "default" : origin, scope: `server.${randomId()}.`, since: Date.now() };
}

function save(selection: Selection) {
  SecureStore.setItem(key, JSON.stringify(selection));
}

function valid(value: unknown): value is Selection {
  if (!value || typeof value !== "object") return false;
  return (
    "origin" in value &&
    typeof value.origin === "string" &&
    (value.origin === "default" || serverAddress(value.origin) === value.origin) &&
    "scope" in value &&
    typeof value.scope === "string" &&
    /^server\.[0-9a-f]{32}\.$/.test(value.scope) &&
    "since" in value &&
    typeof value.since === "number" &&
    Number.isSafeInteger(value.since) &&
    value.since > 0
  );
}

/** Only an absent choice can use the original installation's bearer and drafts. */
export function loadServer() {
  try {
    const saved = SecureStore.getItem(key);
    if (saved === null) return session({ origin: "default", scope: "", since: 0 });
    const selection: unknown = JSON.parse(saved);
    if (valid(selection)) return session(selection);
  } catch {
    // Android can restore encrypted preferences without their Keystore key.
  }
  const recovery = fresh(API_URL);
  try {
    save(recovery);
  } catch {
    // Use this isolated session even if the device cannot persist it.
  }
  return session(recovery);
}

function session({ origin: choice, scope, since }: Selection) {
  const origin = choice === "default" ? API_URL : choice;
  const store = createSecureTokenStore(scope + TOKEN_KEY);
  let active = true;
  let switching = false;
  const tokens: TokenStore = {
    getToken: async () => (active ? store.getToken() : null),
    setToken: async (token) => {
      if (active) await store.setToken(token);
    },
    clearToken: () => store.clearToken(),
  };
  return {
    origin,
    scope,
    since,
    tokens,
    active: () => active,
    async change(next: string, unregister: () => Promise<unknown>) {
      if (!active || switching || serverAddress(next) !== next) throw new Error("Invalid server");
      switching = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        // A disconnected device cannot remove the remote registration. Never reuse it on another server.
        await Promise.race([
          unregister().catch(() => {}),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, 10000);
          }),
        ]);
        const selection = fresh(next);
        save(selection);
        active = false;
        await store.clearToken().catch(() => {});
        return session(selection);
      } finally {
        clearTimeout(timer);
        switching = false;
      }
    },
  };
}
export type ServerSession = ReturnType<typeof loadServer>;
