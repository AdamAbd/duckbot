import type { ApiClient, Platform } from "@duckbot/data";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { ensurePushSetup, pushPermission, registerPush } from "./push";

const key = "duckbot.phonePush";
type DeviceApi = Pick<ApiClient, "registerDevice" | "removeDevice">;
type State = "on" | "off" | "denied" | "unsupported";

async function update(api: DeviceApi, action: "sync" | "enable" | "disable" | "sign-out"): Promise<State> {
  const stored = await SecureStore.getItemAsync(key);
  if (action === "sign-out") {
    if (stored && stored !== "off") {
      await api.removeDevice(stored);
      await SecureStore.deleteItemAsync(key);
    }
    return "off";
  }
  if (action === "disable") {
    if (stored && stored !== "off") await api.removeDevice(stored);
    await SecureStore.setItemAsync(key, "off");
    return "off";
  }
  if (action === "sync" && stored === "off") return "off";
  await ensurePushSetup();
  if (action === "enable" && (await pushPermission()) === "undetermined") {
    await Notifications.requestPermissionsAsync();
  }
  const permission = await pushPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  const registration = await registerPush();
  if (!registration) return "unsupported";
  if (stored && stored !== "off" && stored !== registration.token) await api.removeDevice(stored);
  await api.registerDevice({ ...registration, appVersion: Constants.expoConfig?.version ?? "0.0.0" });
  if (stored !== registration.token) await SecureStore.setItemAsync(key, registration.token);
  return "on";
}

/** Complete a sign-in registration before a later opt-out. */
export function createPhonePush(): NonNullable<Platform["phonePush"]> {
  let queue = Promise.resolve();
  return (api, action) => {
    const result = queue.then(() => update(api, action));
    queue = result.then(
      () => {},
      () => {},
    );
    return result;
  };
}
