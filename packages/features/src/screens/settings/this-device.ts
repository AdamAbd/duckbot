import { useApiClient, useMe, usePlatform, usePushDevice, type Platform } from "@duckbot/data";
import { useCallback, useEffect, useRef, useState } from "react";
import { useFeaturesConfig } from "../../app/config";
import { useOnAppFocus } from "../../app/focus";
import type { UiStorage } from "../../app/user-text";

/**
 * - `blocked`: the browser or the phone refuses notifications. Only the User can change it there.
 * - `unsupported`: this device cannot show notifications.
 */
export type DeviceState = "loading" | "on" | "off" | "blocked" | "unsupported";

/** The last action that failed: the check of the state, or the change to this state. */
type Failure = "check" | "on" | "off";

/** The switch of the Desktop app. M43 moves it to the server. */
const DESKTOP_KEY = "duckbot.deviceEnabled";
/** `This Desktop` is on, as it is before the first choice. */
export const isDesktopOn = (storage: UiStorage) => storage.get(DESKTOP_KEY) !== "off";
/** The User who turned notifications on or off on this device, so it is not their first time. */
const CHOSEN_KEY = "duckbot.notificationsChosen";

const fromPhone = (status: Awaited<ReturnType<NonNullable<Platform["phonePush"]>>>): DeviceState =>
  status === "denied" ? "blocked" : status;

/**
 * Notifications on this device only: the permission, the registration, and the support. The choice of the
 * account (`useNotificationSettings`) is separate, so one can fail without the other. It asks for the
 * permission only in `change(true)`.
 */
export function useThisDevice() {
  const platform = usePlatform();
  const api = useApiClient();
  const { enable, disable } = usePushDevice();
  const { storage } = useFeaturesConfig();
  const userId = useMe().data?.user.id;
  const [state, setState] = useState<DeviceState>("loading");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [pending, setPending] = useState(false);
  /** The newest action. An older answer does not replace its result. */
  const action = useRef(0);
  const known = useRef(false);

  const read = useCallback(async (): Promise<DeviceState> => {
    if (platform.kind === "desktop") return isDesktopOn(storage) ? "on" : "off";
    if (platform.kind === "mobile")
      return platform.phonePush ? fromPhone(await platform.phonePush(api, "sync")) : "unsupported";
    const permission = platform.push?.permission() ?? "unsupported";
    if (permission === "unsupported") return "unsupported";
    if (permission === "denied") return "blocked";
    return (await platform.push?.isSubscribed?.()) ? "on" : "off";
  }, [api, platform, storage]);

  /** The new state, or `null` when the check failed or a newer action replaced it. */
  const check = useCallback(async () => {
    const id = ++action.current;
    try {
      const now = await read();
      if (id !== action.current) return null;
      known.current = true;
      setState(now);
      // A change that failed stays, until the device has the state that the User asked for.
      setFailure((failed) =>
        (failed === "on" && now === "off") || (failed === "off" && now === "on") ? failed : null,
      );
      return now;
    } catch {
      if (id !== action.current) return null;
      // A device that is known keeps its state: a phone that opens again without a network keeps its switch.
      setFailure((failed) => failed ?? (known.current ? null : "check"));
      return null;
    }
  }, [read]);

  useEffect(() => {
    void check();
    return () => {
      action.current++;
    };
  }, [check]);
  // The User can change the permission in the browser or in the phone settings and come back.
  useOnAppFocus(() => {
    if (!pending) void check();
  });

  const set = async (on: boolean): Promise<DeviceState> => {
    if (platform.kind === "desktop") {
      storage.set(DESKTOP_KEY, on ? "on" : "off");
      return on ? "on" : "off";
    }
    if (platform.kind === "mobile") return fromPhone(await platform.phonePush!(api, on ? "enable" : "disable"));
    if (!on) {
      await disable();
      return "off";
    }
    try {
      if (await enable()) return "on";
    } catch (error) {
      // The browser has a subscription that the server does not know. Without this, the next check shows `on`.
      await platform.push?.unsubscribe().catch(() => undefined);
      throw error;
    }
    const permission = platform.push?.permission();
    // With the permission, the registration failed. Without it, the User refused or closed the question.
    if (permission === "granted") throw new Error("No registration");
    return permission === "denied" ? "blocked" : "off";
  };

  async function change(on: boolean) {
    const id = ++action.current;
    setPending(true);
    try {
      const now = await set(on);
      if (userId && now === (on ? "on" : "off")) storage.set(CHOSEN_KEY, userId);
      if (id !== action.current) return;
      known.current = true;
      setState(now);
      setFailure(null);
    } catch {
      if (id === action.current) setFailure(on ? "on" : "off");
    } finally {
      setPending(false);
    }
  }

  async function retry() {
    if (!failure) return;
    if (failure !== "check") return change(failure === "on");
    setPending(true);
    await check();
    setPending(false);
  }

  const shown = state === "blocked" || state === "unsupported" ? null : failure;
  return {
    kind: platform.kind,
    state,
    failure: shown,
    pending,
    firstTime:
      platform.kind !== "desktop" &&
      state === "off" &&
      !shown &&
      userId !== undefined &&
      storage.get(CHOSEN_KEY) !== userId,
    change,
    check,
    retry,
  };
}
