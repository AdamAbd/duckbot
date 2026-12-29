// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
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

afterEach(cleanup);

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
