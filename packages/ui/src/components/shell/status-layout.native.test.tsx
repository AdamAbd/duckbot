// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));

const { StatusLayout } = await import("./status-layout.native");
const avatar = vi.spyOn(await import("../brand/duck-avatar-src"), "duckAvatarSrc");

afterEach(() => {
  cleanup();
  avatar.mockClear();
});

describe("native page recovery", () => {
  it.each([
    [404, "research-bot"],
    [500, "code-bot"],
  ] as const)("shows the branded %i page", (status, character) => {
    const home = vi.fn();
    const retry = vi.fn();
    const title = status === 404 ? "Page not found" : "Something went wrong";
    const { container } = render(
      <StatusLayout status={status} title={title} description="Details" onHome={home} onRetry={retry} />,
    );
    expect(screen.getByRole("img", { name: "Duck Bot" })).toBeTruthy();
    expect(screen.getByText(String(status))).toBeTruthy();
    expect(screen.getByRole("heading", { name: title })).toBeTruthy();
    expect(avatar).toHaveBeenCalledWith(character, 88);
    expect(container.querySelectorAll("svg[data-svg]")).toHaveLength(2);
    if (status === 500) {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(retry).toHaveBeenCalledOnce();
      expect(home).not.toHaveBeenCalled();
    } else {
      expect(screen.queryByText("Try again")).toBeNull();
    }
    fireEvent.click(screen.getByRole("button", { name: "Go home" }));
    expect(home).toHaveBeenCalledOnce();
  });
});
