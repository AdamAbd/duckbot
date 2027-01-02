import * as SecureStore from "expo-secure-store";

/** Production Worker. Dev builds point elsewhere with `EXPO_PUBLIC_API_URL` (Metro inlines it). */
export const PRODUCTION_API_URL = "https://duckbot.adamabd.id";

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

const DRAFT_KEY_PREFIX = "duckbot.draft.";
const isDraftKey = (key: string) => key.startsWith(DRAFT_KEY_PREFIX);
const safeKey = (key: string) => `ui.${key.replace(/[^A-Za-z0-9._-]/g, "_")}`;

/**
 * Resolves the effective social sign-in providers from build-time env, runtime server discovery,
 * and the dev-only `FAKE_OAUTH` flag.
 */
export function resolveSocialProviders(
  configured: ReadonlyArray<"google" | "github">,
  discovered: ReadonlyArray<"google" | "github"> | undefined,
  fakeOauth: boolean,
): ReadonlyArray<"google" | "github"> {
  const base = configured.length > 0 ? configured : (discovered ?? configured);
  if (fakeOauth && !base.includes("github")) return [...base, "github"];
  return base;
}

/**
 * Small synchronous UI memory for `FeaturesRoot` (last-seen time of a chat, dismissed prompts,
 * and Composer drafts). Non-draft keys persist via SecureStore; `duckbot.draft.*` keys stay in
 * memory so rapid typing never hits Keystore encryption or Android's 2048-byte entry limit.
 */
export function createUiStorage(scope = "") {
  const memory = new Map<string, string>();

  const remove = (key: string) => {
    memory.delete(key);
    if (isDraftKey(key)) return;
    void Promise.resolve()
      .then(() => SecureStore.deleteItemAsync(scope + safeKey(key)))
      .catch(() => {
        // UI memory only: losing it is harmless.
      });
  };

  return {
    get(key: string): string | null {
      if (memory.has(key)) return memory.get(key) ?? null;
      if (isDraftKey(key)) return null;
      try {
        const value = SecureStore.getItem(scope + safeKey(key));
        if (value !== null) memory.set(key, value);
        return value;
      } catch {
        return null;
      }
    },
    set(key: string, value: string) {
      if (value === "") {
        remove(key);
        return;
      }
      memory.set(key, value);
      if (isDraftKey(key)) return;
      try {
        SecureStore.setItem(scope + safeKey(key), value);
      } catch {
        // UI memory only: losing it is harmless.
      }
    },
    keys: () => [...memory.keys()].filter(isDraftKey),
    remove,
    clear: remove,
  };
}
