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

function start(
  token: string | null,
  options: {
    denied?: boolean;
    fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  } = {},
) {
  const { denied = false } = options;
  const getToken = vi.fn(async () => token);
  const clearToken = vi.fn(async () => {});
  if (denied) getToken.mockRejectedValueOnce(new Error("denied"));
  let callback: ((link: string) => void) | undefined;
  const openExternal = vi.fn(async (_url: string) => {});
  const platform = createMemoryPlatform({
    tokens: { getToken, setToken: vi.fn(), clearToken },
    openExternal,
    onDeepLink: async (handler) => {
      callback = handler;
      return () => {};
    },
  });
  const fetchSpy = vi.fn(
    options.fetch ??
      (async (url: string) =>
        url.endsWith("/providers") ? Response.json(["github"]) : new Response(null, { status: 401 })),
  );
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", fetchSpy);
  const rendered = render(<App apiBaseUrl={PRODUCTION_API_URL} socialProviders={[]} platform={platform} />);
  return {
    ...rendered,
    getToken,
    clearToken,
    openExternal,
    fetchSpy,
    send: (link: string) => callback?.(link),
  };
}

describe("Desktop sign-in", () => {
  it("retries Keychain access and uses only providers enabled by web", async () => {
    const { getToken, openExternal, send } = start(null, { denied: true });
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

  it("does not retry 401 responses when signed out", async () => {
    window.history.replaceState(null, "", "#/sign-in");
    const { fetchSpy } = start(null);
    await screen.findByText("GitHub");
    await new Promise((r) => setTimeout(r, 100));
    const meCalls = fetchSpy.mock.calls.filter(([url]) => String(url).endsWith("/api/me"));
    expect(meCalls).toHaveLength(1);
  });

  it("does not flash hardcoded OAuth providers while discovery is pending", async () => {
    window.history.replaceState(null, "", "#/");
    let resolveProviders!: (response: Response) => void;
    const providersPending = new Promise<Response>((resolve) => {
      resolveProviders = resolve;
    });
    start(null, {
      fetch: async (url: string) =>
        url.endsWith("/providers") ? providersPending : new Response(null, { status: 401 }),
    });
    await screen.findByText("Sign in to Duck Bot");
    expect(screen.queryByText("Google")).toBeNull();
    expect(screen.queryByText("GitHub")).toBeNull();
    resolveProviders(Response.json(["github"]));
    await screen.findByText("GitHub");
    expect(screen.queryByText("Google")).toBeNull();
  });

  it("clears the stored token when recovering from an expired session", async () => {
    window.history.replaceState(null, "", "#/");
    const { clearToken, fetchSpy } = start("expired");
    await screen.findByText("Sign in to continue");
    fireEvent.click(screen.getByText("Sign in"));
    await screen.findByText("GitHub");
    expect(clearToken).toHaveBeenCalledOnce();
    const meCalls = fetchSpy.mock.calls.filter(([url]) => String(url).endsWith("/api/me"));
    expect(meCalls.length).toBeGreaterThanOrEqual(2);
    const lastHeaders = new Headers(meCalls[meCalls.length - 1]?.[1]?.headers);
    expect(lastHeaders.get("authorization")).toBeNull();
  });

  it("prevents default file navigation on window dragover and drop", async () => {
    window.history.replaceState(null, "", "#/");
    const { unmount } = start(null);
    await screen.findByText("GitHub");

    const dragover = new Event("dragover", { cancelable: true });
    window.dispatchEvent(dragover);
    expect(dragover.defaultPrevented).toBe(true);

    const drop = new Event("drop", { cancelable: true });
    window.dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(true);

    unmount();

    const afterUnmount = new Event("drop", { cancelable: true });
    window.dispatchEvent(afterUnmount);
    expect(afterUnmount.defaultPrevented).toBe(false);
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
