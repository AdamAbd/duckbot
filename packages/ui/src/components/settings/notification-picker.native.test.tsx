// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";

let fontScale = 1;
vi.mock("react-native", async () => ({
  ...(await import("../../test/rn-mock.native")),
  useWindowDimensions: () => ({ width: 390, fontScale }),
}));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));
// The ES module does not load in Node.
vi.mock("@rn-primitives/radio-group", async () => {
  const { createContext, useContext } = await import("react");
  const Choose = createContext<(value: string) => void>(() => {});
  type Part = { children?: React.ReactNode; value: string; accessibilityLabel?: string };
  return {
    Root: ({ children, onValueChange }: Part & { onValueChange: (value: string) => void }) => (
      <Choose.Provider value={onValueChange}>{children}</Choose.Provider>
    ),
    Item: ({ children, value, accessibilityLabel }: Part) => {
      const choose = useContext(Choose);
      return (
        <button aria-label={accessibilityLabel} onClick={() => choose(value)}>
          {children}
        </button>
      );
    },
  };
});

const { NotificationPicker } = await import("./notification-picker.native");

afterEach(() => {
  cleanup();
  fontScale = 1;
});

it("has the same three choices as web", () => {
  const onValueChange = vi.fn();
  render(<NotificationPicker label="Tell me about" value="needs-you" onValueChange={onValueChange} />);
  expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
    "Needs you",
    "Everything",
    "Nothing",
  ]);
  fireEvent.click(screen.getByRole("button", { name: "Everything" }));
  expect(onValueChange).toHaveBeenCalledWith("everything");
});

it("draws selection inside the notification picture without narrowing the preview", () => {
  render(<NotificationPicker label="Tell me about" value="needs-you" onValueChange={vi.fn()} />);
  const picture = screen.getByRole("button", { name: "Needs you" }).firstElementChild!;
  expect(picture.className).toContain("h-26");
  expect(picture.className).not.toContain("border-2");
  expect(picture.lastElementChild?.className).toContain("border-primary");
  expect(picture.lastElementChild?.className).toContain("dark:border-background");
  expect(screen.getByText("Nothing").className).toContain("text-foreground");
  expect(picture.className).not.toContain("p-0.5");
});

it("lets the check wrap below a large notification label", () => {
  render(<NotificationPicker label="Tell me about" value="everything" onValueChange={vi.fn()} />);
  expect(screen.getByText("Everything").parentElement?.className).toContain("flex-wrap");
});

it("leaves room for the full label at double text size", () => {
  fontScale = 2;
  render(<NotificationPicker label="Tell me about" value="everything" onValueChange={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Everything" }).firstElementChild?.className).toContain("w-28");
});
