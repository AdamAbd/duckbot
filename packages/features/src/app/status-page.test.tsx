// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { NavigationProvider } from "../navigation";
import { BOT, Providers, Signed, USER, fakeClient } from "../screens/settings/test-utils";
import { ErrorScreen, NotFoundScreen } from "./route-frame";

afterEach(cleanup);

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
