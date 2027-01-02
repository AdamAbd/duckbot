import { checkServer } from "@duckbot/data";
import Constants from "expo-constants";
import { fetch as request } from "expo/fetch";
import { SCHEME } from "./mobile-platform";

/** Use the Android transport that can refuse redirects and cookies. */
export function probeServer(origin: string, signal: AbortSignal) {
  return checkServer(origin, Constants.expoConfig?.version ?? "0.0.0", request, signal);
}

/** `fetch` for `createApiClient` on mobile: Better Auth checks the origin of auth requests. */
export const mobileFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  if (!headers.has("expo-origin")) headers.set("expo-origin", `${SCHEME}://`);
  return request(input, { ...init, headers, credentials: "omit", redirect: "error" });
};
