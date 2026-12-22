import { DESKTOP_CALLBACK_URL, type ApiClient } from "@duckbot/data";
import * as WebBrowser from "expo-web-browser";
import { SCHEME } from "./mobile-platform";

/**
 * Google/GitHub sign-in on mobile uses the same flow as Desktop (no Better Auth client in the app):
 * open `/api/auth/desktop/start` in an auth session, receive `duckbot://auth/callback?code&state`,
 * then `desktopExchange(code)`. The client's bearer `onToken` stores the token in SecureStore.
 * Returns false when the user closes the browser or the state does not match.
 */
export async function signInWithProvider(api: ApiClient, provider: "google" | "github" | "fake"): Promise<boolean> {
  const state = randomState();
  // `fake` is the dev/E2E provider (`DESKTOP_FAKE_OAUTH_URL`); the server refuses it in production.
  const start = api.desktopSignInUrl(provider as "google" | "github", state);
  const result = await WebBrowser.openAuthSessionAsync(start, DESKTOP_CALLBACK_URL);
  if (result.type !== "success") return false;
  const back = new URL(result.url);
  const code = back.searchParams.get("code");
  if (!code || back.searchParams.get("state") !== state) return false;
  await api.desktopExchange(code);
  return true;
}

/** Return to the sign-in screen. On a cold start, open the home route. */
export function returnFromAuth(router: Pick<typeof import("expo-router").router, "canGoBack" | "back" | "replace">) {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}

/** CSRF state for the OAuth round trip; Hermes has `crypto.getRandomValues` on RN 0.88. */
function randomState(): string {
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** `fetch` for `createApiClient` on mobile: Better Auth checks the origin of auth requests. */
export const mobileFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  if (!headers.has("expo-origin")) headers.set("expo-origin", `${SCHEME}://`);
  return fetch(input, { ...init, headers });
};
