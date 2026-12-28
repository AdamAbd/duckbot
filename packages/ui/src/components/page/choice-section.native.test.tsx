// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));
// The ES modules of these do not load in Node. The row handles the tap.
vi.mock("@rn-primitives/checkbox", () => ({}));
vi.mock("@rn-primitives/separator", () => ({ Root: () => null }));
vi.mock("@rn-primitives/radio-group", async () => {
  const { View } = await import("../../test/rn-mock.native");
  return { Root: View, Item: View, Indicator: () => null };
});

const { ChoiceSection } = await import("./page.native");

afterEach(cleanup);

it("selects an option, and never one that is disabled", () => {
  const onValueChange = vi.fn();
  render(
    <ChoiceSection
      legend="Folders"
      action={<span>Add</span>}
      value="a"
      onValueChange={onValueChange}
      options={[
        { value: "a", title: "First", description: "Starts here" },
        { value: "b", title: "Second" },
        { value: "c", title: "Third", disabled: true },
      ]}
    />,
  );
  expect(screen.getByText("Add")).toBeTruthy();
  fireEvent.click(screen.getByText("Third"));
  expect(onValueChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Second"));
  expect(onValueChange).toHaveBeenCalledWith("b");
});
