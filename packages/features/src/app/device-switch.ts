import type { ApiClient } from "@duckbot/data";
import type { UiStorage } from "./user-text";

/**
 * The last state of the switch of this device. The server has the real one (#232). This copy tells the server the state
 * after a new sign-in, and it moves the choice of an earlier Desktop app, which had it only here.
 */
const KEY = "duckbot.deviceEnabled";

export const lastSwitch = (storage: UiStorage): boolean => storage.get(KEY) !== "off";
export const keepSwitch = (storage: UiStorage, on: boolean): void => storage.set(KEY, on ? "on" : "off");

/** `This Desktop` on the server. Without an answer it throws, so a Desktop never turns itself on. */
export async function syncDesktop(
  api: Pick<ApiClient, "reportNotificationDevice">,
  storage: UiStorage,
): Promise<boolean> {
  const { state } = await api.reportNotificationDevice({
    surface: "desktop",
    state: lastSwitch(storage) ? "on" : "off",
  });
  const on = state === "on";
  keepSwitch(storage, on);
  return on;
}
