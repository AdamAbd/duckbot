// @vitest-environment jsdom
import { tokens } from "@duckbot/tokens";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";

type Slop = number | { top?: number; bottom?: number } | undefined;
let slop: Slop;
vi.mock("react-native", async () => {
  const rn = await import("../../test/rn-mock.native");
  const Pressable = (props: Record<string, unknown>) => {
    slop = props.hitSlop as Slop;
    return rn.Pressable(props);
  };
  function TextInput(props: Record<string, unknown>) {
    return <rn.TextInput {...props} data-placeholder-color={props.placeholderTextColor} />;
  }
  return { ...rn, Pressable, TextInput };
});
let theme = "light";
vi.mock("uniwind", () =>
  import("../../test/native-mocks").then((m) => ({ ...m.uniwind, useUniwind: () => ({ theme }) })),
);
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));

const { Input } = await import("./input.native");
const { InputGroup, InputGroupInput } = await import("./input-group.native");
const { Button } = await import("./button.native");
const { Select, SelectTrigger, SelectValue } = await import("./select.native");
const { Toggle } = await import("./toggle.native");
const { ToggleGroup, ToggleGroupItem } = await import("./toggle-group.native");

afterEach(() => {
  theme = "light";
  cleanup();
});
const height = (visible: number, area: Slop) =>
  visible + (typeof area === "number" ? 2 * area : (area?.top ?? 0) + (area?.bottom ?? 0));

it("shows an input 40 px high with the input line", () => {
  render(<Input placeholder="Name" />);
  expect(screen.getByPlaceholderText("Name").className).toMatch(/\bh-10\b.*border-input bg-card/);
});

it("has a touch area 48 dp high on Select and Toggle", () => {
  const { rerender } = render(
    <Select>
      <SelectTrigger>
        <SelectValue placeholder="Language" />
      </SelectTrigger>
    </Select>,
  );
  expect(height(32, slop)).toBe(48);
  rerender(
    <Select>
      <SelectTrigger size="sm">
        <SelectValue placeholder="Language" />
      </SelectTrigger>
    </Select>,
  );
  expect(height(28, slop)).toBe(48);
  render(
    <Toggle aria-label="Bold text" size="sm">
      Bold
    </Toggle>,
  );
  expect(height(28, slop)).toBe(48);
  const bold = screen.getByRole("button", { name: "Bold text" });
  expect(bold.getAttribute("aria-selected")).toBe("false");
  fireEvent.click(bold);
  expect(bold.getAttribute("aria-selected")).toBe("true");
});

it("does not open a disabled Select", () => {
  render(
    <Select>
      <SelectTrigger disabled>
        <SelectValue placeholder="Language" />
      </SelectTrigger>
    </Select>,
  );
  expect(screen.getByRole<HTMLButtonElement>("button").disabled).toBe(true);
});

it("shows tabs on one page as a white tab in a grey track, 48 dp for the finger", () => {
  render(
    <ToggleGroup type="single" aria-label="Policy mode" variant="track" size="sm" defaultValue="simple">
      <ToggleGroupItem value="simple">Simple</ToggleGroupItem>
      <ToggleGroupItem value="custom">Custom</ToggleGroupItem>
      <ToggleGroupItem value="icon" aria-label="Favorites" />
    </ToggleGroup>,
  );
  expect(screen.getByRole("button", { name: "Favorites" })).toBeTruthy();
  const group = screen.getByRole("group", { name: "Policy mode" });
  expect(group.classList.contains("min-h-12")).toBe(true);
  expect(group.firstElementChild!.classList.contains("bg-track")).toBe(true);
  const custom = screen.getByText("Custom").closest("button")!;
  expect(custom.className).not.toContain("bg-raised-active");
  expect(custom.getAttribute("aria-selected")).toBe("false");
  fireEvent.click(custom);
  expect(custom.getAttribute("aria-selected")).toBe("true");
  expect(screen.getByRole("button", { name: "Simple" }).getAttribute("aria-selected")).toBe("false");
  expect(custom.className).toContain("bg-raised-active");
  expect(height(26, slop)).toBe(48);
});

it("shows an active filter in grey", () => {
  render(
    <Button variant="secondary" aria-pressed>
      Email
    </Button>,
  );
  expect(screen.getByRole("button").className).toContain("bg-accent shadow-none");
});

it("shows an invalid field in the line of its Input Group", () => {
  const view = (invalid: boolean) => (
    <InputGroup>
      <InputGroupInput aria-invalid={invalid} />
    </InputGroup>
  );
  const { rerender } = render(view(true));
  expect(screen.getByRole("group").className).toContain("border-destructive");
  rerender(view(false));
  expect(screen.getByRole("group").className).toContain("border-input");
});

it("leaves a 48 dp target around the 40 dp input and input group", () => {
  render(
    <>
      <Input placeholder="Name" />
      <InputGroup>
        <InputGroupInput placeholder="Search" />
      </InputGroup>
    </>,
  );
  for (const label of ["Name", "Search"]) {
    expect(screen.getByPlaceholderText(label).closest(".min-h-12")).toBeTruthy();
  }
});

it("keeps the editable search at 44 dp inside a flexible 48 dp target", () => {
  render(
    <InputGroup className="flex-1 h-11">
      <InputGroupInput type="search" placeholder="Search" />
    </InputGroup>,
  );
  const face = screen.getByRole("group");
  expect(face.classList.contains("h-11")).toBe(true);
  expect(face.classList.contains("flex-1")).toBe(false);
  expect(face.closest(".min-h-12")?.classList.contains("flex-1")).toBe(true);
});

it("renders a search group as a grey pill without an input border", () => {
  render(
    <InputGroup>
      <InputGroupInput type="search" placeholder="Search models" />
    </InputGroup>,
  );
  const group = screen.getByRole("group");
  expect(group.classList.contains("bg-track")).toBe(true);
  expect(group.classList.contains("border")).toBe(false);
});

it("changes the search placeholder with the phone theme", () => {
  const field = () => (
    <InputGroup>
      <InputGroupInput type="search" placeholder="Search Bots" />
    </InputGroup>
  );
  const { rerender } = render(field());
  const color = () => screen.getByPlaceholderText("Search Bots").getAttribute("data-placeholder-color");
  expect(color()).toBe(tokens.color.light.mutedForeground);
  theme = "dark";
  rerender(field());
  expect(color()).toBe(tokens.color.dark.mutedForeground);
});
