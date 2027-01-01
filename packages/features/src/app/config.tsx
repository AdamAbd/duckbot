import {
  clearSessionCache,
  queryKeys,
  useApiClient,
  useMe,
  useOnSignOut,
  usePlatform,
  usePushDevice,
  useSessionEnded,
} from "@duckbot/data";
import { effectiveThemeChoice } from "@duckbot/domain";
import { AppShellHost, Toaster } from "@duckbot/ui";
import { AccountDeletionSync } from "./account-deletion";
import { onlineManager, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from "react";
import { useSettingsOpen } from "../navigation";
import { forgetKeptTimeZone, useDeviceTimeZone } from "./device-zone";
import { keepSwitch, lastSwitch, syncBrowser, syncDesktop } from "./device-switch";
import { reportUserActivity } from "./user-activity";
import { useOnAppFocus } from "./focus";
import {
  NO_USER_TEXT,
  closeOtherUserTexts,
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
  authServer?: (disabled: boolean) => ReactNode;
  desktopSidebar?: "macos" | "standard";
  /** OAuth providers the server enables (web: `VITE_DUCKBOT_AUTH_PROVIDERS`). Default: none. */
  socialProviders?: ReadonlyArray<"google" | "github">;
  /** Web: leave the SPA for an OAuth URL in the same tab. Others use `platform.openExternal`. */
  openWebAccount?: (page?: "download") => Promise<void>;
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
      <TimeZoneSync storage={value.storage} />
      {/* Before `UserTextSync`, which saves the new User of this browser. */}
      <DeviceSync storage={value.storage} />
      <UserTextSync storage={value.storage} />
      <AccountDeletionSync storage={value.storage} />
      <AppShellHost>{children}</AppShellHost>
      <Toasts />
    </ConfigContext.Provider>
  );
}

/** Toasts: top right, but at the bottom while Settings is open, where the top has its own controls. */
function Toasts() {
  const settings = useSettingsOpen();
  return settings ? <Toaster position="bottom-right" /> : <Toaster />;
}

/** Local cache of the last server Theme, so the next start paints the right theme at once. */
export const THEME_STORAGE_KEY = "duckbot.theme";

/**
 * M8 Theme on every Surface: the User's stored choice (`GET /api/me`) wins; before it loads, the
 * cached choice; else `system`. The platform paints it (`platform.applyTheme`).
 */
function ThemeSync({ storage }: { storage: UiStorage }) {
  const platform = usePlatform();
  const qc = useQueryClient();
  const me = useMe();
  const server = me.data?.user.theme;
  // Another Surface can change the Theme and the Time zone.
  useOnAppFocus(() => {
    if (server) void qc.refetchQueries({ queryKey: queryKeys.me, stale: true }, { cancelRefetch: false });
  });
  useEffect(() => {
    const choice = effectiveThemeChoice(server, storage.get(THEME_STORAGE_KEY));
    if (server) storage.set(THEME_STORAGE_KEY, server);
    platform.applyTheme?.(choice);
  }, [platform, server, storage]);
  return null;
}

/** After each start: the name of this device, and its place in the devices with notifications. */
function DeviceSync({ storage }: { storage: UiStorage }) {
  const api = useApiClient();
  const qc = useQueryClient();
  const { kind, push, thisDevice } = usePlatform();
  const { register, disable } = usePushDevice();
  const userId = useMe().data?.user.id;
  const opened = useCallback(() => {
    if (userId && onlineManager.isOnline()) void reportUserActivity(api, userId);
  }, [api, userId]);
  useEffect(opened, [opened]);
  useOnAppFocus(opened);
  useEffect(() => {
    if (!userId) return;
    // The next start tries again. An older server does not have the route. The mobile app has its own `PushBridge`.
    void thisDevice?.()
      .then((device) => api.nameDevice(device))
      .catch(() => undefined);
    // A different User turned on these notifications in this browser. This User did not.
    const lastUser = storage.get(SESSION_USER_KEY);
    const otherUser = lastUser !== null && lastUser !== userId;
    const saveDevice = async () => {
      if (kind === "desktop") {
        await syncDesktop(api, storage);
        return;
      }
      if (await push?.isSubscribed?.()) {
        if (!otherUser) {
          const on = await register(lastSwitch(storage));
          if (on !== null) return keepSwitch(storage, on);
        } else await disable();
      }
      await syncBrowser(api, storage, push);
    };
    void saveDevice()
      .then(() => qc.invalidateQueries({ queryKey: queryKeys.notificationDevices }))
      .catch(() => undefined);
  }, [api, disable, kind, push, qc, register, storage, thisDevice, userId]);
  // Another device can change the switch. This device remembers it for the next sign-in.
  useOnAppFocus(() => {
    if (userId) void (kind === "desktop" ? syncDesktop(api, storage) : syncBrowser(api, storage, push)).catch(() => {});
  });
  return null;
}

/** `Keep` in General ends when the time zone of the device changes, also while Settings is closed. */
function TimeZoneSync({ storage }: { storage: UiStorage }) {
  const zone = useDeviceTimeZone();
  useEffect(() => forgetKeptTimeZone(storage, zone), [storage, zone]);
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

/**
 * Keeps the text of the User with the session. Sign-out deletes the text here and only here. When
 * the User of the browser changes in another tab, this tab forgets the session and its text too.
 */
function UserTextSync({ storage }: { storage: UiStorage }) {
  const qc = useQueryClient();
  const userId = useMe().data?.user.id;
  useOnSignOut(useCallback((id: string) => deleteUserText(storage, id), [storage]));
  // The User logged out this device on another one. As after an expired session, the text stays for this User.
  useSessionEnded(
    useCallback(() => {
      if (userId) closeUserText(storage, userId);
      clearSessionCache(qc);
    }, [qc, storage, userId]),
  );
  useEffect(() => deleteOldText(storage), [storage]);
  useEffect(() => {
    if (!userId) return;
    closeOtherUserTexts(storage, userId);
    if (!storage.onChange) return;
    const text = userTextFor(storage, userId);
    storage.set(SESSION_USER_KEY, userId);
    return storage.onChange(() => {
      // Signed out there, or the session ended and another User signed in there. In the second case
      // the stored text stays for its User. The sign-in screen loads the new session.
      if (text.isOpen && storage.get(SESSION_USER_KEY) === userId) return;
      closeUserText(storage, userId);
      clearSessionCache(qc);
    });
  }, [qc, storage, userId]);
  return null;
}
