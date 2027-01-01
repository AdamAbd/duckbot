// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));

const { Button, ButtonAction } = await import("./button.native");

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("shows Loading with its label and sends nothing on a press", () => {
  const onPress = vi.fn();
  render(
    <Button loading disabled loadingLabel="Pairing…" onPress={onPress}>
      Pair
    </Button>,
  );
  const button = screen.getByRole("button", { name: "Pairing…" });
  expect(button.getAttribute("aria-busy")).toBe("true");
  expect(button.className).not.toContain("opacity-50");
  expect(screen.getByRole("progressbar")).toBeTruthy();
  fireEvent.click(button);
  expect(onPress).not.toHaveBeenCalled();
});

it("locks at once and shows the spinner only after 0.3 s", () => {
  vi.useFakeTimers();
  const onPress = vi.fn();
  const view = (loading: boolean) => (
    <Button loading={loading} loadingLabel="Saving…" onPress={onPress}>
      Save
    </Button>
  );
  const { rerender } = render(view(false));
  rerender(view(true));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(onPress).not.toHaveBeenCalled();
  act(() => void vi.advanceTimersByTime(300));
  expect(screen.getByRole("button", { name: "Saving…" })).toBeTruthy();
  rerender(view(false));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(onPress).toHaveBeenCalledTimes(1);
});

it("gives the 44 px dialog button its tones", () => {
  render(<ButtonAction tone="danger">Delete</ButtonAction>);
  const button = screen.getByRole("button", { name: "Delete" });
  expect(button.className).toContain("min-h-11");
  expect(screen.getByText("Delete").classList.contains("shrink")).toBe(true);
  expect(button.className).toContain("bg-destructive");
});

it("replaces the icon label with its Loading state", () => {
  render(<Button size="icon" aria-label="Add" loading loadingLabel="Adding…" />);
  expect(screen.getByRole("button", { name: "Adding…" }).getAttribute("aria-busy")).toBe("true");
});

it("tells an iOS screen reader about the new label", async () => {
  const rn = await import("react-native");
  const announce = vi.spyOn(rn.AccessibilityInfo, "announceForAccessibility");
  const platform = rn.Platform as { OS: string };
  platform.OS = "ios";
  render(
    <Button loading loadingLabel="Saving…">
      Save
    </Button>,
  );
  platform.OS = "android";
  expect(announce).toHaveBeenCalledWith("Saving…");
});

it("fades a still Loading icon when the User reduces motion", async () => {
  const { Animated } = await import("react-native");
  const timing = vi.spyOn(Animated, "timing");
  try {
    await act(async () => {
      render(
        <Button loading loadingLabel="Saving…">
          Save
        </Button>,
      );
    });
    expect(screen.getByRole("progressbar").querySelector("svg")).toBeTruthy();
    expect(timing).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ toValue: 1 }));
  } finally {
    timing.mockRestore();
  }
});

it("allows small buttons to grow for large Android text", () => {
  render(<Button size="sm">Send a test</Button>);
  expect(screen.getByRole("button").className).toContain("min-h-7");
});
