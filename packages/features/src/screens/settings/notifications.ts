import {
  useNotificationSettings as usePreferences,
  usePlatform,
  usePushDevice,
  useUpdateNotificationSettings,
} from "@duckbot/data";
import { useState, useEffect } from "react";

export function deviceLabel(kind: "web" | "desktop" | "mobile"): { title: string; description: string } {
  if (kind === "desktop") return { title: "This Desktop", description: "Show notifications on this Desktop." };
  if (kind === "mobile") return { title: "This phone", description: "Show notifications on this phone." };
  return { title: "This browser", description: "Show notifications in this browser." };
}

export function useNotificationSettings() {
  const platform = usePlatform();
  const preferences = usePreferences();
  const save = useUpdateNotificationSettings();
  const push = usePushDevice();
  const web = platform.kind === "web";
  const [deviceOn, setDeviceOn] = useState(() => {
    if (web) return false;
    try {
      return globalThis.localStorage?.getItem("duckbot.deviceEnabled") !== "off";
    } catch {
      return true;
    }
  });
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [permission, setPermission] = useState(push.permission);

  useEffect(() => {
    if (!web || pending) return;
    let current = true;
    const refresh = () => {
      setPermission(platform.push?.permission() ?? "unsupported");
      void platform.push
        ?.isSubscribed?.()
        .then((on) => {
          if (current) setDeviceOn(on);
        })
        .catch(() => {
          if (current) setFailed(true);
        });
    };
    refresh();
    globalThis.addEventListener?.("focus", refresh);
    return () => {
      current = false;
      globalThis.removeEventListener?.("focus", refresh);
    };
  }, [platform, web, pending]);

  async function setDeviceEnabled(on: boolean) {
    if (!web) {
      setDeviceOn(on);
      try {
        globalThis.localStorage?.setItem("duckbot.deviceEnabled", on ? "on" : "off");
      } catch {
        /* Use the current session. */
      }
      return;
    }
    setPending(true);
    setFailed(false);
    try {
      if (on) {
        if (!(await push.enable())) {
          setFailed(true);
          return;
        }
      } else await push.disable();
      setDeviceOn(on);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  const blocked = web && permission === "denied";
  const unsupported = web && permission === "unsupported";
  return {
    preferences,
    deviceOn: deviceOn && !blocked && !unsupported,
    blocked,
    unsupported,
    pending,
    failed,
    device: deviceLabel(platform.kind),
    save,
    setDeviceEnabled,
  };
}
