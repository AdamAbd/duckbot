import { clearSession, queryKeys, useMe, useOnSignOut, usePlatform } from "@duckbot/data";
import { effectiveThemeChoice } from "@duckbot/domain";
import { Toaster } from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from "react";
import {
  NO_USER_TEXT,
  closeUserText,
  deleteOldText,
  deleteUserText,
  userTextFor,
  type UiStorage,
  type UserText,
} from "./user-text";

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
  storage?: UiStorage;
}

const memory = new Map<string, string>();
const memoryStorage: UiStorage = {
  get: (k: string) => memory.get(k) ?? null,
  set: (k: string, v: string) => {
    if (v === "") memory.delete(k);
    else memory.set(k, v);
  },
  keys: () => [...memory.keys()],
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
      <UserTextSync storage={value.storage} />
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
function ThemeSync({ storage }: { storage: UiStorage }) {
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

/** Drafts and unsent messages of the signed-in User. */
export function useUserText(): UserText {
  const { storage } = useFeaturesConfig();
  const userId = useMe().data?.user.id;
  return userId ? userTextFor(storage, userId) : NO_USER_TEXT;
}

/** The User of the newest tab. The tabs of a browser share one session. */
const SESSION_USER_KEY = "duckbot.sessionUser";

/** The one place that deletes the text of the User at sign-out, from this tab and from other tabs. */
function UserTextSync({ storage }: { storage: UiStorage }) {
  const qc = useQueryClient();
  const userId = useMe().data?.user.id;
  useOnSignOut(useCallback((id: string) => deleteUserText(storage, id), [storage]));
  useEffect(() => deleteOldText(storage), [storage]);
  useEffect(() => {
    if (!userId || !storage.onChange) return;
    const text = userTextFor(storage, userId);
    storage.set(SESSION_USER_KEY, userId);
    return storage.onChange(() => {
      if (!text.isOpen) {
        // The User signed out in another tab.
        closeUserText(storage, userId);
        clearSession(qc);
      } else if (storage.get(SESSION_USER_KEY) !== userId) {
        // Another User signed in there after this session ended. The drafts of this User stay.
        void qc.invalidateQueries({ queryKey: queryKeys.me });
      }
    });
  }, [qc, storage, userId]);
  return null;
}
