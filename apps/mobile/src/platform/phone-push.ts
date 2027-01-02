import type { ApiClient, Platform } from "@duckbot/data";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { ensurePushSetup, pushPermission, registerPush } from "./push";

/** The token that the server has. An earlier version saved `off` here, and removed the token from the server. */
const tokenKey = "duckbot.phonePush";
/** `off`: the last state that the server had for this phone. It stays after a sign-out. */
const preferenceKey = "duckbot.phonePushSwitch";
type DeviceApi = Pick<ApiClient, "registerDevice" | "removeDevice" | "reportNotificationDevice">;
type State = "on" | "off" | "denied" | "unsupported";

async function update(
  scope: string,
  api: DeviceApi,
  action: "sync" | "enable" | "disable" | "sign-out",
): Promise<State> {
  const key = scope + tokenKey;
  const switchKey = scope + preferenceKey;
  const stored = await SecureStore.getItemAsync(key);
  const token = stored === "off" ? null : stored;
  const wasOff = async () => stored === "off" || (await SecureStore.getItemAsync(switchKey)) === "off";
  const keep = async (on: boolean): Promise<State> => {
    const state = on ? "on" : "off";
    await SecureStore.setItemAsync(switchKey, state);
    return state;
  };
  if (action === "sign-out") {
    if (token) {
      // Another device can change the switch after the last start.
      const { enabled } = await api.removeDevice(token);
      if (enabled !== undefined) await keep(enabled);
      await SecureStore.deleteItemAsync(key);
    }
    return "off";
  }
  if (action === "disable") {
    // The server keeps the token, so another device can turn this phone on again.
    await api.reportNotificationDevice({ surface: "mobile", state: "off", changed: true });
    return keep(false);
  }
  await ensurePushSetup();
  if (action === "enable" && (await pushPermission()) === "undetermined") {
    await Notifications.requestPermissionsAsync();
  }
  const permission = await pushPermission();
  if (permission !== "granted") {
    const denied = permission === "denied";
    // The other devices show it. This phone knows it already, also without the server.
    // Android can ask again after the User stopped the notifications in its settings: no other device can turn it on.
    await api
      .reportNotificationDevice({
        surface: "mobile",
        state: denied || token ? "blocked" : "unregistered",
        enabled: !(await wasOff()),
      })
      .catch(() => {});
    return denied ? "denied" : "off";
  }
  const registration = await registerPush();
  if (!registration) return "unsupported";
  const { enabled } = await api.registerDevice({
    ...registration,
    appVersion: Constants.expoConfig?.version ?? "0.0.0",
    ...(action === "enable" ? { enabled: true, changed: true } : { enabled: !(await wasOff()) }),
  });
  if (stored !== registration.token) await SecureStore.setItemAsync(key, registration.token);
  return keep(enabled);
}

/** Complete a sign-in registration before a later opt-out. */
export function createPhonePush(scope = ""): NonNullable<Platform["phonePush"]> {
  let queue = Promise.resolve();
  return (api, action) => {
    const result = queue.then(() => update(scope, api, action));
    queue = result.then(
      () => {},
      () => {},
    );
    return result;
  };
}

/** Android settings can change permission even during a short absence. */
export function phonePushRefresh(sync: () => Promise<unknown>) {
  let last: { permission: string; at: number } | undefined;
  return async () => {
    const permission = await pushPermission();
    if (last?.permission === permission && Date.now() - last.at < 60_000) return;
    await sync();
    last = { permission, at: Date.now() };
  };
}
