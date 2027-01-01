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

it("groups Computer choices with a leading icon and a trailing selection mark", () => {
  const choose = vi.fn();
  render(
    <ChoiceSection
      grouped
      legend="Runs on"
      value="cloud"
      onValueChange={choose}
      options={[
        { value: "cloud", title: "Cloud", icon: <span>Monitor</span> },
        { value: "desktop", title: "Desktop", icon: <span>Laptop</span> },
      ]}
    />,
  );
  const [cloud, desktop] = screen.getAllByRole("radio");
  expect(cloud!.firstElementChild?.textContent).toBe("Monitor");
  expect(cloud!.lastElementChild?.textContent).toBe("");
  expect(cloud!.parentElement!.className).toContain("rounded-surface");
  expect(desktop!.parentElement).toBe(cloud!.parentElement);
  fireEvent.click(desktop!);
  expect(choose).toHaveBeenCalledWith("desktop");
});

it("names the preset group without a duplicate heading and puts its mark after the label", () => {
  const choose = vi.fn();
  render(
    <ChoiceSection
      layout="preset"
      legend="Preset"
      value="ask"
      onValueChange={choose}
      options={[{ value: "ask", title: "Ask for changes", icon: <span>Shield</span> }]}
    />,
  );
  expect(screen.queryByText("Preset")).toBeNull();
  expect(screen.getByLabelText("Preset")).toBeTruthy();
  const row = screen.getByRole("radio");
  expect(row.firstElementChild?.textContent).toBe("Shield");
  expect(row.lastElementChild?.textContent).toBe("");
  fireEvent.click(row);
  expect(choose).toHaveBeenCalledWith("ask");
});

it("shows the Memory format choices with the selection mark on the right", async () => {
  const { ExportFormat } = await import("../memory/memory.native");
  render(<ExportFormat value="json" />);
  expect(screen.queryByText("Format")).toBeNull();
  expect(screen.getByRole("radio", { checked: true }).firstElementChild?.textContent).toContain("JSON");
});
