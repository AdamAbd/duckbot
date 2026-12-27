// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { NavigationProvider } from "../navigation";
import { ErrorScreen, NotFoundScreen } from "./route-frame";

afterEach(cleanup);

describe("Page recovery", () => {
  const navigation = { pathname: "/missing", search: {}, hash: "", navigate: vi.fn(), back: vi.fn() };

  it("opens home from a missing page without retrying a missing address", () => {
    render(
      <NavigationProvider value={navigation}>
        <NotFoundScreen />
      </NavigationProvider>,
    );
    expect(screen.getByRole("heading", { name: /404.*Page not found/ })).toBeTruthy();
    expect(screen.queryByText("Try again")).toBeNull();
    fireEvent.click(screen.getByText("Go home"));
    expect(navigation.navigate).toHaveBeenCalledWith("/chat/chief-of-staff", { replace: true });
  });

  it("retries the failed operation without navigating", () => {
    const retry = vi.fn();
    const navigate = vi.fn();
    render(
      <NavigationProvider value={{ ...navigation, navigate }}>
        <ErrorScreen onRetry={retry} />
      </NavigationProvider>,
    );
    expect(screen.getByRole("heading", { name: /500.*Something went wrong/ })).toBeTruthy();
    fireEvent.click(screen.getByText("Try again"));
    expect(retry).toHaveBeenCalledOnce();
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Go home"));
    expect(navigate).toHaveBeenCalledWith("/chat/chief-of-staff", { replace: true });
  });
});
