import * as SecureStore from "expo-secure-store";

/** Production Worker. Dev builds point elsewhere with `EXPO_PUBLIC_API_URL` (Metro inlines it). */
export const PRODUCTION_API_URL = "https://duckbot-web.adam2802002.workers.dev";

/**
 * API origin. Default production. A USB phone reaches a local Worker with
 * `EXPO_PUBLIC_API_URL=http://localhost:3000` plus `adb reverse tcp:3000 tcp:3000`.
 */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? PRODUCTION_API_URL).replace(/\/$/, "");

/** Social providers the server enables, comma separated (`google,github`; `fake` in dev). Default none. */
export const SOCIAL_PROVIDERS: ReadonlyArray<"google" | "github"> = (process.env.EXPO_PUBLIC_AUTH_PROVIDERS ?? "")
  .split(",")
  .map((p) => p.trim())
  .filter((p): p is "google" | "github" => p === "google" || p === "github");

/** Dev only: the server's fake OAuth provider (`DESKTOP_FAKE_OAUTH_URL`), shown as the GitHub button. */
export const FAKE_OAUTH = process.env.EXPO_PUBLIC_FAKE_OAUTH === "1";

const memory = new Map<string, string>();
const safeKey = (key: string) => `ui.${key.replace(/[^A-Za-z0-9._-]/g, "_")}`;

/**
 * Small synchronous UI memory for `FeaturesRoot` (last-seen time of a chat, dismissed prompts).
 * Backed by SecureStore's synchronous API, with an in-memory copy for speed. Never Secrets.
 */
export function createUiStorage() {
  return {
    get(key: string): string | null {
      if (memory.has(key)) return memory.get(key) ?? null;
      try {
        const value = SecureStore.getItem(safeKey(key));
        if (value !== null) memory.set(key, value);
        return value;
      } catch {
        return null;
      }
    },
    set(key: string, value: string) {
      memory.set(key, value);
      try {
        SecureStore.setItem(safeKey(key), value);
      } catch {
        // UI memory only: losing it is harmless.
      }
    },
  };
}
