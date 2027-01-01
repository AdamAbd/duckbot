// @vitest-environment jsdom
import { ApiError, createBrowserPlatform, PlatformProvider, useSignOut } from "@duckbot/data";
import { onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { NavigationProvider } from "../navigation";
import { BOT, Providers, Signed, USER, fakeClient } from "../screens/settings/test-utils";
import { ErrorScreen, NotFoundScreen, RouteFrame } from "./route-frame";
import { safeRedirect } from "./session";

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

describe("Page recovery", () => {
  const navigation = { pathname: "/missing", search: {}, hash: "", navigate: vi.fn(), back: vi.fn() };

  const guest = fakeClient({ me: () => Promise.reject(new Error("signed out")) });

  it("opens home from a missing page without retrying a missing address", () => {
    render(
      <Providers client={guest}>
        <NavigationProvider value={navigation}>
          <NotFoundScreen />
        </NavigationProvider>
      </Providers>,
    );
    expect(screen.getByRole("heading", { name: /404.*Page not found/ })).toBeTruthy();
    expect(screen.queryByText("Try again")).toBeNull();
    fireEvent.click(screen.getByText("Go home"));
    expect(navigation.navigate).toHaveBeenCalledWith("/", { replace: true });
  });

  it("retries the failed operation without navigating", () => {
    const retry = vi.fn();
    const navigate = vi.fn();
    render(
      <Providers client={guest}>
        <NavigationProvider value={{ ...navigation, navigate }}>
          <ErrorScreen onRetry={retry} />
        </NavigationProvider>
      </Providers>,
    );
    expect(screen.getByRole("heading", { name: /500.*Something went wrong/ })).toBeTruthy();
    fireEvent.click(screen.getByText("Try again"));
    expect(retry).toHaveBeenCalledOnce();
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Go home"));
    expect(navigate).toHaveBeenCalledWith("/", { replace: true });
  });

  it("opens the Chief of Staff for a signed-in User, because the last conversation can be the page that failed", async () => {
    const navigate = vi.fn();
    render(
      <Providers client={fakeClient({ me: async () => ({ user: USER, bots: [BOT] }) })}>
        <NavigationProvider value={{ ...navigation, navigate }}>
          <Signed>
            <ErrorScreen />
          </Signed>
        </NavigationProvider>
      </Providers>,
    );
    fireEvent.click(await screen.findByText("Go home"));
    expect(navigate).toHaveBeenCalledWith("/chat/chief-of-staff", { replace: true });
  });
});

describe("Try again", () => {
  const navigate = vi.fn();
  const nav = { pathname: "/desk", search: {}, hash: "", navigate, back: vi.fn() };
  const signedIn = { user: USER, bots: [BOT] };

  function show(me: () => Promise<unknown>, Screen = () => <p>Desk content</p>) {
    render(
      <Providers client={fakeClient({ me })}>
        <NavigationProvider value={nav}>
          <RouteFrame route={{ path: "/desk", component: Screen }} />
        </NavigationProvider>
      </Providers>,
    );
  }
  const retry = () => screen.findByRole("button", { name: "Try again" });

  it("shows Loading for one check, comes back after an error, and then opens the page", async () => {
    const down = new ApiError(500, "internal", "D1_ERROR: private detail");
    let fail!: (error: unknown) => void;
    const me = vi
      .fn<() => Promise<unknown>>()
      .mockRejectedValueOnce(down)
      .mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
      .mockResolvedValue(signedIn);
    show(me);
    const button = await retry();
    // The page starts no check without a click.
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(me).toHaveBeenCalledOnce();
    fireEvent.click(button);
    const waiting = await screen.findByRole("button", { name: "Loading…" });
    fireEvent.click(waiting);
    expect(me).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("heading", { name: /500/ })).toBeTruthy();
    await act(async () => fail(down));
    expect(document.body.textContent).not.toContain("private detail");
    fireEvent.click(await retry());
    expect(await screen.findByText("Desk content")).toBeTruthy();
    expect(me).toHaveBeenCalledTimes(3);
  });

  it("opens the page after the cause of a render error is gone", async () => {
    let broken = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    show(
      async () => signedIn,
      () => {
        if (broken) throw new Error("private detail");
        return <p>Desk content</p>;
      },
    );
    fireEvent.click(await retry());
    expect(screen.getByRole("heading", { name: /500.*Something went wrong/ })).toBeTruthy();
    expect(document.body.textContent).not.toContain("private detail");
    broken = false;
    fireEvent.click(await retry());
    expect(await screen.findByText("Desk content")).toBeTruthy();
    log.mockRestore();
  });

  it("keeps a mobile page private until the first session check can run", async () => {
    onlineManager.setOnline(false);
    const me = vi.fn(async () => signedIn);
    render(
      <Providers client={fakeClient({ me })}>
        <PlatformProvider platform={{ ...createBrowserPlatform(), kind: "mobile" }}>
          <NavigationProvider value={nav}>
            <RouteFrame route={{ path: "/desk", component: () => <p>Desk content</p> }} />
          </NavigationProvider>
        </PlatformProvider>
      </Providers>,
    );
    expect(await screen.findByText("Could not load Duck Bot")).toBeTruthy();
    expect(screen.queryByText("Desk content")).toBeNull();
    expect(me).not.toHaveBeenCalled();
    act(() => onlineManager.setOnline(true));
    expect(await screen.findByText("Desk content")).toBeTruthy();
    expect(me).toHaveBeenCalledOnce();
  });

  it("says that the first load has no connection, and opens the page when the connection returns", async () => {
    onlineManager.setOnline(false);
    const me = vi.fn<() => Promise<unknown>>().mockRejectedValue(new TypeError("Failed to fetch"));
    show(me);
    expect(await screen.findByText("Could not load Duck Bot")).toBeTruthy();
    expect(screen.queryByText(/404|500|Failed to fetch/)).toBeNull();
    fireEvent.click(await retry());
    await waitFor(() => expect(me).toHaveBeenCalledTimes(2));
    expect(await retry()).toBeTruthy();
    me.mockResolvedValue(signedIn);
    act(() => onlineManager.setOnline(true));
    expect(await screen.findByText("Desk content")).toBeTruthy();
  });
});

describe("The return address", () => {
  it("does not send the next User back to Settings after Log out", async () => {
    const navigate = vi.fn();
    function Account() {
      const signOut = useSignOut();
      return <button onClick={() => signOut.mutate()}>Log out</button>;
    }
    render(
      <Providers client={fakeClient({ me: async () => ({ user: USER, bots: [BOT] }), signOut: async () => undefined })}>
        <NavigationProvider value={{ pathname: "/desk", search: { settings: "" }, hash: "", navigate, back: vi.fn() }}>
          <RouteFrame route={{ path: "/desk", component: Account }} />
        </NavigationProvider>
      </Providers>,
    );
    fireEvent.click(await screen.findByText("Log out"));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/sign-in", { replace: true }));
  });

  it("keeps the query and the hash of the link", async () => {
    const navigate = vi.fn();
    render(
      <Providers client={fakeClient({ me: () => Promise.reject(new ApiError(401, "unauthorized", "Sign in")) })}>
        <NavigationProvider
          value={{ pathname: "/desk", search: { settings: "account" }, hash: "notifications", navigate, back: vi.fn() }}
        >
          <RouteFrame route={{ path: "/desk", component: () => null }} />
        </NavigationProvider>
      </Providers>,
    );
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    const to = new URL(navigate.mock.calls[0]![0], "http://app.test");
    expect(safeRedirect(to.searchParams.get("redirect")!)).toBe("/desk?settings=account#notifications");
  });

  it.each(["https://evil.test", "//evil.test", "/\\evil.test", "/\t/evil.test", "/\n/evil.test", "desk", ""])(
    "rejects %j",
    (value) => expect(safeRedirect(value)).toBeNull(),
  );
});
