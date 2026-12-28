// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { WorkedTrace } from "../chat/worked-trace.web";
import { Button } from "./button.web";
import { Checkbox } from "./checkbox.web";
import { Label } from "./label.web";
import { Progress } from "./progress.web";
import { RadioGroup, RadioGroupItem } from "./radio-group.web";
import { Separator } from "./separator.web";
import { Switch } from "./switch.web";
import { Tabs, TabsList, TabsTrigger } from "./tabs.web";
import { Toggle } from "./toggle.web";
import { ToggleGroup, ToggleGroupItem } from "./toggle-group.web";

afterEach(cleanup);

const focused = () => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent;
/** Base UI moves the focus in a microtask. */
const press = async (key: string, expected: string) => {
  fireEvent.keyDown(document.activeElement!, { key });
  await waitFor(() => expect(focused()).toBe(expected));
};
const on = (role: string) =>
  screen
    .getAllByRole(role)
    .filter((el) => el.getAttribute("aria-checked") === "true" || el.getAttribute("aria-selected") === "true")
    .map((el) => el.getAttribute("aria-label") ?? el.textContent);

function Choices({ onChange }: { onChange?: (...args: unknown[]) => void }) {
  return (
    <>
      <Switch name="switch" aria-label="Switch" onCheckedChange={onChange} />
      <Checkbox name="checkbox" value="yes" defaultChecked id="box" onCheckedChange={onChange} />
      <Label htmlFor="box">Checkbox</Label>
      <RadioGroup name="radio" defaultValue="a" onValueChange={onChange}>
        <RadioGroupItem value="a" aria-label="A" />
        <RadioGroupItem value="b" aria-label="B" />
      </RadioGroup>
    </>
  );
}

it("submits and resets Switch, Checkbox and Radio Group", () => {
  const onChange = vi.fn();
  const { container } = render(
    <form>
      <Choices onChange={onChange} />
    </form>,
  );
  const form = container.querySelector("form")!;
  const values = () => Object.fromEntries(new FormData(form));
  expect(values()).toEqual({ checkbox: "yes", radio: "a" });

  fireEvent.click(screen.getByRole("switch", { name: "Switch" }));
  fireEvent.click(screen.getByText("Checkbox"));
  fireEvent.click(screen.getByRole("radio", { name: "B" }));
  expect(values()).toEqual({ switch: "on", radio: "b" });
  expect(onChange.mock.calls).toEqual([[true], [false], ["b"]]);

  // `form.reset()` needs `act`, which `fireEvent` gives.
  fireEvent.reset(form);
  expect(values()).toEqual({ checkbox: "yes", radio: "a" });
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");
  expect(screen.getByRole("checkbox").getAttribute("aria-checked")).toBe("true");
  expect(on("radio")).toEqual(["A"]);
});

it("resets a value that the parent holds", () => {
  function Form() {
    const [checked, setChecked] = useState(false);
    return (
      <form aria-label="Form">
        <Switch checked={checked} onCheckedChange={setChecked} />
      </form>
    );
  }
  render(<Form />);
  fireEvent.click(screen.getByRole("switch"));
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true");
  fireEvent.reset(screen.getByRole("form"));
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");
});

it("does not submit the form with the Enter key on a Checkbox", async () => {
  const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
  render(
    <form onSubmit={onSubmit}>
      <Checkbox />
      <button type="submit">Save</button>
    </form>,
  );
  fireEvent.keyDown(screen.getByRole("checkbox"), { key: "Enter" });
  await Promise.resolve();
  expect(onSubmit).not.toHaveBeenCalled();
});

it("moves in a Radio Group: arrows select, Home and End only move", async () => {
  render(
    <RadioGroup defaultValue="b">
      <RadioGroupItem value="a" aria-label="A" />
      <RadioGroupItem value="b" aria-label="B" />
      <RadioGroupItem value="c" aria-label="C" disabled />
      <RadioGroupItem value="d" aria-label="D" />
    </RadioGroup>,
  );
  act(() => screen.getByRole("radio", { name: "B" }).focus());
  await press("ArrowDown", "D");
  await waitFor(() => expect(on("radio")).toEqual(["D"]));
  await press("ArrowRight", "A");
  await waitFor(() => expect(on("radio")).toEqual(["A"]));
  await press("End", "D");
  expect(on("radio")).toEqual(["A"]);
  await press("Home", "A");
  await press("ArrowUp", "D");
  await waitFor(() => expect(on("radio")).toEqual(["D"]));
});

it("opens a tab when the focus moves to it", async () => {
  const onValueChange = vi.fn();
  render(
    <Tabs defaultValue="a" onValueChange={onValueChange}>
      <TabsList>
        {["a", "b", "c"].map((value) => (
          <TabsTrigger key={value} value={value}>
            {value}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>,
  );
  act(() => screen.getByRole("tab", { name: "a" }).focus());
  for (const [key, tab] of [
    ["ArrowRight", "b"],
    ["End", "c"],
    ["ArrowRight", "a"],
    ["ArrowLeft", "c"],
    ["Home", "a"],
    ["PageDown", "c"],
  ] as const) {
    await press(key, tab);
    expect(on("tab")).toEqual([tab]);
  }
  expect(onValueChange.mock.calls.map((args) => args.length)).toEqual([1, 1, 1, 1, 1, 1]);
});

it("moves in a Toggle Group without a change of its value", async () => {
  const onValueChange = vi.fn();
  render(
    <ToggleGroup type="single" defaultValue="b" onValueChange={onValueChange} aria-label="Group">
      {["a", "b", "c"].map((value) => (
        <ToggleGroupItem key={value} value={value}>
          {value}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>,
  );
  expect(screen.getByRole("radiogroup", { name: "Group" })).toBeTruthy();
  act(() => screen.getByRole("radio", { name: "b" }).focus());
  await press("ArrowRight", "c");
  await press("ArrowRight", "a");
  await press("ArrowDown", "b");
  await press("ArrowUp", "a");
  await press("End", "c");
  await press("Home", "a");
  expect(onValueChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("radio", { name: "a" }));
  expect(on("radio")).toEqual(["a"]);
  fireEvent.click(screen.getByRole("radio", { name: "a" }));
  expect(onValueChange.mock.calls).toEqual([["a"], [""]]);
});

it("does not count a Button beside an item as an item", async () => {
  render(
    <ToggleGroup type="single" orientation="vertical" defaultValue="a">
      {["a", "b"].map((value) => (
        <div key={value}>
          <ToggleGroupItem value={value}>{value}</ToggleGroupItem>
          <Button>Star</Button>
        </div>
      ))}
    </ToggleGroup>,
  );
  act(() => screen.getByRole("radio", { name: "a" }).focus());
  await press("PageDown", "b");
  await press("ArrowRight", "a");
  await press("ArrowDown", "b");
});

it("goes to the item that is on when the focus enters the group", () => {
  const group = (value: string) => (
    <ToggleGroup type="single" value={value}>
      <ToggleGroupItem value="a">a</ToggleGroupItem>
      <ToggleGroupItem value="b">b</ToggleGroupItem>
    </ToggleGroup>
  );
  const { rerender } = render(group("a"));
  rerender(group("b"));
  act(() => screen.getByRole("radio", { name: "a" }).focus());
  expect(focused()).toBe("b");
});

it("stays at the item with the focus when the User comes back from another window", async () => {
  render(
    <ToggleGroup type="single" defaultValue="a">
      <ToggleGroupItem value="a">a</ToggleGroupItem>
      <ToggleGroupItem value="b">b</ToggleGroupItem>
    </ToggleGroup>,
  );
  act(() => screen.getByRole("radio", { name: "a" }).focus());
  await press("ArrowRight", "b");
  // The browser sends both events and keeps `document.activeElement`.
  fireEvent.focusOut(screen.getByRole("radio", { name: "b" }));
  fireEvent.focusIn(screen.getByRole("radio", { name: "b" }));
  expect(focused()).toBe("b");
});

it("keeps more than one item on in a Toggle Group of type `multiple`", () => {
  const onValueChange = vi.fn();
  render(
    <ToggleGroup type="multiple" defaultValue={["a"]} onValueChange={onValueChange}>
      <ToggleGroupItem value="a">a</ToggleGroupItem>
      <ToggleGroupItem value="b">b</ToggleGroupItem>
    </ToggleGroup>,
  );
  fireEvent.click(screen.getByRole("button", { name: "b" }));
  expect(onValueChange.mock.calls).toEqual([[["a", "b"]]]);
  expect(screen.getAllByRole("button", { pressed: true })).toHaveLength(2);
});

it("announces the state of a Toggle, a Progress and a decorative Separator", () => {
  const { container } = render(
    <>
      <Toggle>Bold</Toggle>
      <Progress value={40} aria-label="Limit" />
      <Separator />
      <Separator decorative={false} orientation="vertical" />
    </>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Bold", pressed: false }));
  expect(screen.getByRole("button", { name: "Bold", pressed: true })).toBeTruthy();
  expect(screen.getByRole("progressbar", { name: "Limit" }).getAttribute("aria-valuenow")).toBe("40");
  expect(container.querySelector<HTMLElement>('[data-slot="progress-indicator"]')!.style.transform).toBe(
    "translateX(-60%)",
  );
  expect(screen.getAllByRole("separator").map((el) => el.getAttribute("aria-orientation"))).toEqual(["vertical"]);
  expect(container.querySelector('[role="none"]')!.hasAttribute("aria-orientation")).toBe(false);
});

it("opens and closes the Worked Trace, and announces its state", () => {
  render(<WorkedTrace state="done" elapsedMs={1000} steps={[{ id: "1", label: "Read a file", status: "done" }]} />);
  const trigger = screen.getByRole("button");
  expect(trigger.tagName).toBe("BUTTON");
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  const content = document.getElementById(trigger.getAttribute("aria-controls")!);
  expect(content?.textContent).toContain("Read a file");
  fireEvent.click(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByText("Read a file")).toBeNull();
});

it("has the same HTML on the server and in the first browser render", async () => {
  const page = (
    <>
      <Choices />
      <Tabs defaultValue="b">
        <TabsList>
          <TabsTrigger value="a">a</TabsTrigger>
          <TabsTrigger value="b">b</TabsTrigger>
        </TabsList>
      </Tabs>
      <ToggleGroup type="single" defaultValue="b">
        <ToggleGroupItem value="a">a</ToggleGroupItem>
        <ToggleGroupItem value="b">b</ToggleGroupItem>
      </ToggleGroup>
      <Progress value={40} />
      <WorkedTrace state="done" elapsedMs={1000} steps={[]} />
    </>
  );
  const container = document.createElement("div");
  container.innerHTML = renderToString(page);
  document.body.append(container);
  expect(on("tab")).toEqual(["b"]);
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const recovered = vi.fn();
  const root = await act(async () => hydrateRoot(container, page, { onRecoverableError: recovered }));
  expect(recovered).not.toHaveBeenCalled();
  expect(errors.mock.calls.filter(([text]) => /hydrat|did not match/i.test(String(text)))).toEqual([]);
  errors.mockRestore();
  act(() => root.unmount());
  container.remove();
});
