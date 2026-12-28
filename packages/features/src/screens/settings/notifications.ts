import {
  useNotificationSettings as usePreferences,
  useApiClient,
  usePageVisible,
  usePlatform,
  usePushDevice,
  useUpdateNotificationSettings,
} from "@duckbot/data";
import { useState, useEffect } from "react";

export function deviceLabel(kind: "web" | "desktop" | "mobile"): { title: string; description: string } {
  if (kind === "desktop")
    return {
      title: "This Desktop",
      description:
        "Show notifications on this Desktop. If you do not see them, allow Duck Bot in the notification settings of your system.",
    };
  if (kind === "mobile") return { title: "This phone", description: "Show notifications on this phone." };
  return { title: "This browser", description: "Show notifications in this browser." };
}

export function useNotificationSettings() {
  const platform = usePlatform();
  const preferences = usePreferences();
  const save = useUpdateNotificationSettings();
  const push = usePushDevice();
  const api = useApiClient();
  const mobile = platform.kind === "mobile";
  // The User can change the permission in the phone settings and come back.
  const visible = usePageVisible();
  const [phone, setPhone] = useState<"on" | "off" | "denied" | "unsupported">("off");
  const web = platform.kind === "web";
  const [deviceOn, setDeviceOn] = useState(() => {
    if (web || mobile) return false;
    try {
      return globalThis.localStorage?.getItem("duckbot.deviceEnabled") !== "off";
    } catch {
      return true;
    }
  });
  const [pending, setPending] = useState(mobile);
  const [failed, setFailed] = useState(false);
  const [requested, setRequested] = useState<boolean>();
  const [permission, setPermission] = useState(push.permission);

  useEffect(() => {
    if (!mobile || !visible) return;
    if (!platform.phonePush) {
      setPhone("unsupported");
      setPending(false);
      return;
    }
    let current = true;
    void platform
      .phonePush(api, "sync")
      .then((status) => {
        if (current) setPhone(status);
      })
      .catch(() => {
        if (current) setFailed(true);
      })
      .finally(() => {
        if (current) setPending(false);
      });
    return () => {
      current = false;
    };
  }, [api, mobile, platform, visible]);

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
    setRequested(undefined);
    if (!web && !mobile) {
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
      if (mobile && platform.phonePush) {
        setPhone(await platform.phonePush(api, on ? "enable" : "disable"));
        return;
      }
      if (on) {
        if (!(await push.enable())) {
          setRequested(on);
          setFailed(true);
          return;
        }
      } else await push.disable();
      setDeviceOn(on);
    } catch {
      setRequested(on);
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  /** Reads the browser permission again. True: not blocked now. */
  function checkPermission(): boolean {
    const now = platform.push?.permission() ?? "unsupported";
    setPermission(now);
    return now !== "denied";
  }
  const blocked = mobile ? phone === "denied" : web && permission === "denied";
  const unsupported = mobile ? phone === "unsupported" : web && permission === "unsupported";
  return {
    preferences,
    mobile,
    deviceOn: mobile ? phone === "on" : deviceOn && !blocked && !unsupported,
    blocked,
    checkPermission,
    unsupported,
    pending,
    failed,
    async retryDevice() {
      if (pending || blocked || unsupported) return;
      if (requested !== undefined) return setDeviceEnabled(requested);
      setPending(true);
      try {
        if (mobile && platform.phonePush) setPhone(await platform.phonePush(api, "sync"));
        else setDeviceOn((await platform.push?.isSubscribed?.()) ?? false);
        setFailed(false);
      } catch {
        setFailed(true);
      } finally {
        setPending(false);
      }
    },
    device: deviceLabel(platform.kind),
    save,
    setDeviceEnabled,
  };
}
