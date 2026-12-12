import { NotificationPreferences } from "@duckbot/domain";
import { usePlatform } from "@duckbot/data";
import { useCallback, useEffect, useState } from "react";

/**
 * Notification settings (G9–G11). The delivery mechanics and their API belong to another agent.
 * Until `@duckbot/data` has preference hooks, the kind switches live on this device only
 * (local storage on web and Desktop). The device switch uses the platform permission.
 *
 * TODO(notifications): replace `readLocal`/`writeLocal` with `useNotificationPreferences()` and
 * `useUpdateNotificationPreferences()` when the API exists.
 */
export type DevicePermission = "granted" | "default" | "denied" | "unsupported";

const KEY = "duckbot.notifications";

function readLocal(): NotificationPreferences {
  const fallback: NotificationPreferences = {
    deviceEnabled: true,
    needsYou: true,
    doneWhileAway: false,
    runStartedOnDesktop: true,
  };
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (!raw) return fallback;
    const parsed = NotificationPreferences.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(prefs: NotificationPreferences): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Private mode: keep the in-memory value.
  }
}

function readPermission(): DevicePermission {
  const N = (globalThis as { Notification?: { permission: NotificationPermission } }).Notification;
  return N ? N.permission : "unsupported";
}

export function deviceLabel(kind: "web" | "desktop" | "mobile"): { title: string; description: string } {
  if (kind === "desktop") return { title: "This Desktop", description: "Show notifications on this Desktop." };
  if (kind === "mobile") return { title: "This phone", description: "Show notifications on this phone." };
  return { title: "This browser", description: "Show notifications in this browser." };
}

export function useNotificationSettings() {
  const platform = usePlatform();
  const [prefs, setPrefs] = useState<NotificationPreferences>(readLocal);
  const [permission, setPermission] = useState<DevicePermission>(readPermission);

  useEffect(() => {
    const onFocus = () => setPermission(readPermission());
    globalThis.addEventListener?.("focus", onFocus);
    return () => globalThis.removeEventListener?.("focus", onFocus);
  }, []);

  const update = useCallback((next: Partial<NotificationPreferences>) => {
    setPrefs((current) => {
      const merged = { ...current, ...next, runStartedOnDesktop: true as const };
      writeLocal(merged);
      return merged;
    });
  }, []);

  const setDeviceEnabled = useCallback(
    async (enabled: boolean) => {
      if (enabled && permission === "default") {
        const N = (globalThis as { Notification?: { requestPermission(): Promise<NotificationPermission> } })
          .Notification;
        const result = N ? await N.requestPermission() : "granted";
        setPermission(result);
        if (result !== "granted") return;
      }
      update({ deviceEnabled: enabled });
    },
    [permission, update],
  );

  const blocked = permission === "denied";
  const deviceOn = !blocked && prefs.deviceEnabled && (permission === "granted" || permission === "unsupported");
  return { prefs, deviceOn, blocked, device: deviceLabel(platform.kind), update, setDeviceEnabled };
}
