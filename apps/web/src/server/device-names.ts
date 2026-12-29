import type { DeviceApp } from "@duckbot/domain";

/** The app of a request, from headers that each Duck Bot app sends. Null: a browser, or another client. */
export function appOfRequest(headers: Headers | undefined): Exclude<DeviceApp, "web"> | null {
  const origin = headers?.get("origin") ?? "";
  // The WebView of Tauri: macOS and Linux, then Windows, then development.
  if (/^(tauri:\/\/localhost|https?:\/\/tauri\.localhost|http:\/\/localhost:1420)$/.test(origin)) return "desktop";
  if (headers?.get("expo-origin") !== "duckbot://") return null;
  return isAppleApp(headers.get("user-agent") ?? "") ? "ios" : "android";
}

const isAppleApp = (userAgent: string) => /CFNetwork|Darwin/.test(userAgent);

/** The app of a sign-in from before the server saved it. Null: an app, but the user agent does not tell which one. */
export function appOfUserAgent(userAgent: string): DeviceApp | null {
  if (/^okhttp/i.test(userAgent)) return "android";
  if (isAppleApp(userAgent)) return "ios";
  return userAgent === "" ? null : "web";
}

const BROWSERS: ReadonlyArray<[RegExp, string]> = [
  [/Edg(e|A|iOS)?\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
];
const SYSTEMS: ReadonlyArray<[RegExp, string]> = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/CrOS/, "ChromeOS"],
  [/Macintosh|Mac OS X/, "Mac"],
  [/Linux/, "Linux"],
];
const find = (list: ReadonlyArray<[RegExp, string]>, text: string) => list.find(([test]) => test.test(text))?.[1];

/** `Chrome on Windows`. Only words of the lists above: a user agent is untrusted text. */
export function browserName(userAgent: string): string {
  const system = find(SYSTEMS, userAgent);
  return `${find(BROWSERS, userAgent) ?? "Browser"}${system ? ` on ${system}` : ""}`;
}

/** For an app that sent no name. */
export function nameOfApp(app: DeviceApp | null, userAgent: string): string {
  if (app === "web") return browserName(userAgent);
  if (app === "android") return "Android phone";
  if (app === "ios") return "iPhone";
  const system = app === "desktop" ? find(SYSTEMS, userAgent) : undefined;
  if (system === "Mac") return "Mac";
  if (system === "Windows") return "Windows PC";
  if (system === "Linux") return "Linux computer";
  return app === "desktop" ? "Computer" : "Duck Bot app";
}
