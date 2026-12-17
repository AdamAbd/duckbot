import { DESKTOP_CALLBACK_URL, type ApiClient } from "@duckbot/data";
import { expect, it, vi } from "vite-plus/test";
import { returnFromAuth, signInWithProvider } from "./auth";

const openAuthSessionAsync = vi.hoisted(() => vi.fn());
vi.mock("expo-web-browser", () => ({ openAuthSessionAsync }));
vi.mock("./mobile-platform", () => ({ SCHEME: "duckbot" }));

it.each(["google", "github"] as const)("exchanges one %s callback with matching state", async (provider) => {
  const desktopExchange = vi.fn();
  const desktopSignInUrl = vi.fn((name: string, state: string) => `https://example.test/${name}?state=${state}`);
  openAuthSessionAsync.mockImplementationOnce(async (start: string, callback: string) => ({
    type: "success",
    url: `${callback}?code=test&state=${new URL(start).searchParams.get("state")}`,
  }));
  expect(await signInWithProvider({ desktopSignInUrl, desktopExchange } as unknown as ApiClient, provider)).toBe(true);
  expect(desktopSignInUrl).toHaveBeenCalledWith(provider, expect.stringMatching(/^[0-9a-f]{32}$/));
  expect(openAuthSessionAsync).toHaveBeenLastCalledWith(expect.stringContaining(provider), DESKTOP_CALLBACK_URL);
  expect(desktopExchange).toHaveBeenCalledExactlyOnceWith("test");
});
it.each([
  { type: "cancel" },
  { type: "success", url: `${DESKTOP_CALLBACK_URL}?code=test&state=wrong` },
  { type: "success", url: DESKTOP_CALLBACK_URL },
])("skips exchange for an invalid browser return", async (result) => {
  const desktopExchange = vi.fn();
  openAuthSessionAsync.mockResolvedValueOnce(result);
  expect(await signInWithProvider({ desktopSignInUrl: vi.fn(), desktopExchange } as unknown as ApiClient, "fake")).toBe(
    false,
  );
  expect(desktopExchange).not.toHaveBeenCalled();
});

it.each([true, false])("returns from the browser with history available = %s", (history) => {
  const router = { canGoBack: () => history, back: vi.fn(), replace: vi.fn() };
  returnFromAuth(router);
  expect(router.back).toHaveBeenCalledTimes(history ? 1 : 0);
  if (history) expect(router.replace).not.toHaveBeenCalled();
  else expect(router.replace).toHaveBeenCalledExactlyOnceWith("/");
});
