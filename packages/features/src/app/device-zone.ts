import { deviceTimeZone } from "@duckbot/domain";
import { useState } from "react";
import { useOnAppFocus } from "./focus";
import type { UiStorage } from "./user-text";

/** `<userId> <zone>`: the User selected `Keep` while this device was in this zone. */
const KEPT_KEY = "duckbot.keptTimeZone";

/** The time zone of this device. It can change while the app is open, for example after a flight. */
export function useDeviceTimeZone(): string | undefined {
  const [zone, setZone] = useState(deviceTimeZone);
  useOnAppFocus(() => setZone(deviceTimeZone()));
  return zone;
}

export const keepTimeZone = (storage: UiStorage, userId: string, zone: string) =>
  storage.set(KEPT_KEY, `${userId} ${zone}`);

export const isTimeZoneKept = (storage: UiStorage, userId: string, zone: string) =>
  storage.get(KEPT_KEY) === `${userId} ${zone}`;

/** The device is in a new zone: when it comes back, the notice shows again. */
export function forgetKeptTimeZone(storage: UiStorage, zone: string | undefined): void {
  const kept = storage.get(KEPT_KEY)?.split(" ")[1];
  if (kept && zone && kept !== zone) storage.set(KEPT_KEY, "");
}
