import { expect, it } from "vite-plus/test";
import { appOfRequest, appOfUserAgent, browserName, nameOfApp } from "./device-names";

const WEBKIT = "AppleWebKit/537.36 (KHTML, like Gecko)";

it.each([
  [`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${WEBKIT} Chrome/131.0.0.0 Safari/537.36`, "Chrome on Windows"],
  [`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${WEBKIT} Chrome/131.0.0.0 Safari/537.36 Edg/131.0`, "Edge on Windows"],
  [
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15",
    "Safari on Mac",
  ],
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) CriOS/131.0 Mobile Safari/604.1", "Chrome on iPhone"],
  [
    `Mozilla/5.0 (Linux; Android 15) ${WEBKIT} SamsungBrowser/27.0 Chrome/125.0 Mobile Safari/537.36`,
    "Samsung Internet on Android",
  ],
  ["Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0", "Firefox on Linux"],
  ["<script>evil</script>", "Browser"],
])("names the browser of %s", (userAgent, name) => {
  expect(browserName(userAgent)).toBe(name);
});

it("finds the app of a request and of an old sign-in", () => {
  const of = (headers: Record<string, string>) => appOfRequest(new Headers(headers));
  expect(of({ origin: "http://tauri.localhost" })).toBe("desktop");
  expect(of({ "expo-origin": "duckbot://", "user-agent": "DuckBot/1 CFNetwork/1568 Darwin/24.0" })).toBe("ios");
  expect(of({ origin: "https://tauri.localhost.evil.example" })).toBeNull();
  expect(appOfRequest(undefined)).toBeNull();
  expect(appOfUserAgent("okhttp/4.12.0")).toBe("android");
  // The code exchange of an app saved no user agent before.
  expect(nameOfApp(appOfUserAgent(""), "")).toBe("Duck Bot app");
});
