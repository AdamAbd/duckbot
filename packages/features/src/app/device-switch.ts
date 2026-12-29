import type { ApiClient, PushCapability } from "@duckbot/data";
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

/** The state of this browser: its permission and its registration are here, and its switch is on the server. */
export async function syncBrowser(
  api: Pick<ApiClient, "reportNotificationDevice">,
  storage: UiStorage,
  push: PushCapability | undefined,
): Promise<"on" | "off" | "blocked" | "unsupported"> {
  const permission = push?.permission() ?? "unsupported";
  if (permission === "unsupported") return "unsupported";
  if (permission !== "granted" || !(await push?.isSubscribed?.())) {
    // The other devices show it. This browser knows it already, also without the server.
    const blocked = permission === "denied";
    await api
      .reportNotificationDevice({
        surface: "web",
        state: blocked ? "blocked" : "unregistered",
        enabled: lastSwitch(storage),
      })
      .catch(() => undefined);
    return blocked ? "blocked" : "off";
  }
  // Another device can turn this browser off and on. `on` here only says that it has a registration.
  const { state } = await api.reportNotificationDevice({ surface: "web", state: "on" });
  if (state === "unregistered") return "off";
  keepSwitch(storage, state === "on");
  return state;
}
