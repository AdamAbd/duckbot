import { serverAddress, type TokenStore } from "@duckbot/data";
import * as SecureStore from "expo-secure-store";
import { API_URL } from "./config";
import { createSecureTokenStore, TOKEN_KEY } from "./token-store";

const key = "duckbot.server";
type Selection = { origin: string; generation: number; since: number };

function save(selection: Selection) {
  SecureStore.setItem(key, JSON.stringify(selection));
}

/** Generation zero owns the original installation, including its bearer and drafts. */
export function loadServer() {
  const saved = SecureStore.getItem(key);
  const selection: Selection = saved ? JSON.parse(saved) : { origin: API_URL, generation: 0, since: 0 };
  if (serverAddress(selection.origin) !== selection.origin || !Number.isSafeInteger(selection.generation))
    throw new Error("Invalid server");
  if (!saved) save(selection);
  return session(selection);
}

function session({ origin, generation, since }: Selection) {
  const scope = generation ? `server.${generation}.` : "";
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
        const selection = { origin: next, generation: generation + 1, since: Date.now() };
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
