import { useMe, usePlatform } from "@duckbot/data";
import { effectiveThemeChoice } from "@duckbot/domain";
import { Toaster } from "@duckbot/ui";
import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";

/**
 * App-supplied settings that are not data and not a Platform capability. Every field is optional,
 * so Desktop and Expo can mount `FeaturesRoot` with no config at all.
 */
export interface FeaturesConfig {
  desktopSidebar?: "macos" | "standard";
  /** OAuth providers the server enables (web: `VITE_DUCKBOT_AUTH_PROVIDERS`). Default: none. */
  socialProviders?: ReadonlyArray<"google" | "github">;
  /** Web: leave the SPA for an OAuth URL in the same tab. Others use `platform.openExternal`. */
  openWebAccount?: () => Promise<void>;
  openInPlace?: (url: string) => void;
  /**
   * Mobile: run Google/GitHub sign-in to the end (system browser auth session, deep link, code
   * exchange) and resolve `true` once the session token is stored. Without it the auth screen opens
   * `desktopSignInUrl` and the app finishes the deep link itself (Desktop).
   */
  signInWithProvider?: (provider: "google" | "github") => Promise<boolean>;
  /** Web and Desktop: set the window title. */
  setTitle?: (title: string) => void;
  /** Small synchronous key-value store for UI memory (for example the last-seen time of a chat). */
  storage?: { get(key: string): string | null; set(key: string, value: string): void };
}

const memory = new Map<string, string>();
const memoryStorage = {
  get: (k: string) => memory.get(k) ?? null,
  set: (k: string, v: string) => void memory.set(k, v),
};

const ConfigContext = createContext<Required<Pick<FeaturesConfig, "socialProviders" | "storage">> & FeaturesConfig>({
  socialProviders: [],
  storage: memoryStorage,
});

export function useFeaturesConfig() {
  return useContext(ConfigContext);
}

/** Mount once inside the app providers (Query, ApiClient, Platform, Navigation). */
export function FeaturesRoot({ config = {}, children }: { config?: FeaturesConfig; children: ReactNode }) {
  const value = useMemo(
    () => ({ ...config, socialProviders: config.socialProviders ?? [], storage: config.storage ?? memoryStorage }),
    [config],
  );
  return (
    <ConfigContext.Provider value={value}>
      <ThemeSync storage={value.storage} />
      {children}
      <Toaster />
    </ConfigContext.Provider>
  );
}

/** Local cache of the last server Theme, so the next start paints the right theme at once. */
export const THEME_STORAGE_KEY = "duckbot.theme";

/**
 * M8 Theme on every Surface: the User's stored choice (`GET /api/me`) wins; before it loads, the
 * cached choice; else `system`. The platform paints it (`platform.applyTheme`).
 */
function ThemeSync({
  storage,
}: {
  storage: { get(key: string): string | null; set(key: string, value: string): void };
}) {
  const platform = usePlatform();
  const me = useMe();
  const server = me.data?.user.theme;
  useEffect(() => {
    const choice = effectiveThemeChoice(server, storage.get(THEME_STORAGE_KEY));
    if (server) storage.set(THEME_STORAGE_KEY, server);
    platform.applyTheme?.(choice);
  }, [platform, server, storage]);
  return null;
}
