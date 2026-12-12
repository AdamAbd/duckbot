// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { App } from "./app";
import { PRODUCTION_API_URL } from "./config";
import { createMemoryPlatform } from "./platform";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function start(token: string | null, denied = false) {
  const getToken = vi.fn(async () => token);
  if (denied) getToken.mockRejectedValueOnce(new Error("denied"));
  let callback: ((link: string) => void) | undefined;
  const openExternal = vi.fn(async (_url: string) => {});
  const platform = createMemoryPlatform({
    tokens: { getToken, setToken: vi.fn(), clearToken: vi.fn() },
    openExternal,
    onDeepLink: async (handler) => {
      callback = handler;
      return () => {};
    },
  });
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", async (url: string) =>
    url.endsWith("/providers") ? Response.json(["github"]) : new Response(null, { status: 401 }),
  );
  render(<App apiBaseUrl={PRODUCTION_API_URL} socialProviders={[]} platform={platform} />);
  return { getToken, openExternal, send: (link: string) => callback?.(link) };
}

describe("Desktop sign-in", () => {
  it("retries Keychain access and uses only providers enabled by web", async () => {
    const { getToken, openExternal, send } = start(null, true);
    fireEvent.click(await screen.findByText("Try again"));
    fireEvent.click(await screen.findByText("GitHub"));
    expect(screen.queryByText("Google")).toBeNull();
    expect(getToken).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(openExternal).toHaveBeenCalledOnce());
    const url = new URL(openExternal.mock.calls[0]![0]);
    expect(url.origin).toBe(PRODUCTION_API_URL);
    expect(url.searchParams.get("surface")).toBe("desktop");
    const state = url.searchParams.get("state");
    expect(state).toMatch(/^[a-f0-9]{48}$/);
    send("duckbot://auth/callback?error=cancelled&state=" + state);
    fireEvent.click(await screen.findByText("Sign in again"));
    await screen.findByText("GitHub");
  });
  it("offers sign-in when the stored session expires", async () => {
    start("expired");
    await screen.findByText("Sign in to continue");
    fireEvent.click(screen.getByText("Sign in"));
    await screen.findByText("GitHub");
  });
});

describe("Desktop error routes", () => {
  it.each([
    ["/unknown/path", "404", "Page not found"],
    ["/500", "500", "Something went wrong"],
  ])("shows recovery at %s and returns to sign-in for guests", async (path, code, title) => {
    window.history.replaceState(null, "", "#" + path);
    start(null);
    await screen.findByRole("heading", { name: new RegExp(code + ".*" + title) });
    fireEvent.click(screen.getByRole("button", { name: "Go home" }));
    await screen.findByText("GitHub");
  });
});
