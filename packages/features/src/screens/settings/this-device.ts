import { useApiClient, useMe, useNotificationDevices, usePlatform, usePushDevice, type Platform } from "@duckbot/data";
import { useCallback, useEffect, useRef, useState } from "react";
import { useFeaturesConfig } from "../../app/config";
import { keepSwitch, syncDesktop } from "../../app/device-switch";
import { useOnAppFocus } from "../../app/focus";

/**
 * - `blocked`: the browser or the phone refuses notifications. Only the User can change it there.
 * - `unsupported`: this device cannot show notifications.
 */
export type DeviceState = "loading" | "on" | "off" | "blocked" | "unsupported";

/** The last action that failed: the check of the state, or the change to this state. */
type Failure = "check" | "on" | "off";

/** The User who turned notifications on or off on this device, so it is not their first time. */
const CHOSEN_KEY = "duckbot.notificationsChosen";

const fromPhone = (status: Awaited<ReturnType<NonNullable<Platform["phonePush"]>>>): DeviceState =>
  status === "denied" ? "blocked" : status;

/**
 * Notifications on this device only: the permission, the registration, and the support are here, and its switch is on
 * the server. The choice of the account (`useNotificationSettings`) is separate, so one can fail without the other. It
 * asks for the permission only in `change(true)`.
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
  const devices = useNotificationDevices();
  const mine = devices.data?.find((d) => d.current);

  const read = useCallback(async (): Promise<DeviceState> => {
    if (platform.kind === "desktop") return (await syncDesktop(api, storage)) ? "on" : "off";
    if (platform.kind === "mobile")
      return platform.phonePush ? fromPhone(await platform.phonePush(api, "sync")) : "unsupported";
    const permission = platform.push?.permission() ?? "unsupported";
    if (permission === "unsupported") return "unsupported";
    const subscribed = permission === "granted" && (await platform.push?.isSubscribed?.());
    if (!subscribed) {
      // The other devices show it. This page knows it already, also without the server.
      const blocked = permission === "denied";
      await api
        .reportNotificationDevice({ surface: "web", state: blocked ? "blocked" : "unregistered" })
        .catch(() => undefined);
      return blocked ? "blocked" : "off";
    }
    // Another device can turn this browser off and on. `on` here only says that it has a registration.
    const { state: saved } = await api.reportNotificationDevice({ surface: "web", state: "on" });
    if (saved === "unregistered") return "off";
    keepSwitch(storage, saved === "on");
    return saved;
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

  // Also when the list has a new state of this device: another device changed it, or the app registered it now.
  const changing = useRef(false);
  useEffect(() => {
    if (!changing.current) void check();
  }, [check, mine?.state]);
  useEffect(
    () => () => {
      action.current++;
    },
    [],
  );
  // The User can change the permission in the browser or in the phone settings and come back.
  useOnAppFocus(() => {
    void devices.refetch();
    if (!pending) void check();
  });

  const set = async (on: boolean): Promise<DeviceState> => {
    if (platform.kind === "desktop") {
      await api.reportNotificationDevice({ surface: "desktop", state: on ? "on" : "off", changed: true });
      keepSwitch(storage, on);
      return on ? "on" : "off";
    }
    if (platform.kind === "mobile") return fromPhone(await platform.phonePush!(api, on ? "enable" : "disable"));
    if (!on) {
      const { state: saved } = await api.reportNotificationDevice({ surface: "web", state: "off", changed: true });
      // The server does not know this subscription, so the next start must not register it.
      if (saved === "unregistered") await disable();
      keepSwitch(storage, false);
      return "off";
    }
    const registered = await platform.push?.isSubscribed?.();
    try {
      if (await enable()) {
        keepSwitch(storage, true);
        return "on";
      }
    } catch (error) {
      // The server does not know a new subscription, and the next start must not turn it on.
      if (!registered) await platform.push?.unsubscribe().catch(() => undefined);
      throw error;
    }
    const permission = platform.push?.permission();
    // With the permission, the registration failed. Without it, the User refused or closed the question.
    if (permission === "granted") throw new Error("No registration");
    return permission === "denied" ? "blocked" : "off";
  };

  async function change(on: boolean) {
    const id = ++action.current;
    changing.current = true;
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
      changing.current = false;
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
    /** The other devices of the User. */
    others: devices,
    firstTime:
      platform.kind !== "desktop" &&
      state === "off" &&
      !shown &&
      // The server has this device, so it was on before.
      !devices.isPending &&
      !mine &&
      userId !== undefined &&
      storage.get(CHOSEN_KEY) !== userId,
    change,
    check,
    retry,
  };
}
