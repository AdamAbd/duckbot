import { z } from "zod";

/** The app of one sign-in (`Where you're logged in`, M41). */
export const DeviceApp = z.enum(["web", "desktop", "android", "ios"]);
export type DeviceApp = z.infer<typeof DeviceApp>;

const MAX_DEVICE_NAME = 60;

/**
 * A name from a device is untrusted text. Control characters, line breaks, and characters that change the direction of
 * the text become a space.
 */
export function cleanDeviceName(name: string): string {
  const text = name.replace(/[\p{C}\p{Z}]+/gu, " ").trim();
  return Array.from(text).slice(0, MAX_DEVICE_NAME).join("").trimEnd();
}

/** The Desktop and mobile apps send it after each start. A browser sends nothing. */
export const NameDeviceInput = z.object({
  app: DeviceApp.exclude(["web"]),
  name: z.string().max(1000).transform(cleanDeviceName),
});
export type NameDeviceInput = z.input<typeof NameDeviceInput>;

/** One sign-in of the User. `id` cannot sign in, and the session token never goes to a client. */
export const LoggedInDevice = z.object({
  id: z.string(),
  name: z.string(),
  /** Null: an app from before the server saved it. */
  app: DeviceApp.nullable(),
  /** Correct to some minutes. */
  lastUsedAt: z.string(),
  current: z.boolean(),
});
export type LoggedInDevice = z.infer<typeof LoggedInDevice>;

/** The server closes the sockets of a session that ended. The client then reads its session again. */
export const SESSION_ENDED_CLOSE_CODE = 4401;
