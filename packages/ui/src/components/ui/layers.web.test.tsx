// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import * as React from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "./alert-dialog.web";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "./dialog.web";
import { Drawer, DrawerContent, DrawerTitle } from "./drawer.web";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "./dropdown-menu.web";
import { Popover, PopoverContent, PopoverTrigger } from "./popover.web";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "./select.web";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "./sheet.web";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip.web";

afterEach(cleanup);

interface LayerProps {
  children?: React.ReactNode;
  defaultOpen?: boolean;
}

const layers = {
  Dialog: {
    role: "dialog",
    Layer: ({ children, defaultOpen = false }: LayerProps) => (
      <Dialog defaultOpen={defaultOpen}>
        <DialogTrigger>Open</DialogTrigger>
        <DialogContent>
          <DialogTitle>Layer</DialogTitle>
          {children}
        </DialogContent>
      </Dialog>
    ),
  },
  "Alert Dialog": {
    role: "alertdialog",
    Layer: ({ children, defaultOpen = false }: LayerProps) => (
      <AlertDialog defaultOpen={defaultOpen}>
        <AlertDialogTrigger>Open</AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogTitle>Layer</AlertDialogTitle>
          {children}
          <AlertDialogAction>Delete</AlertDialogAction>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
        </AlertDialogContent>
      </AlertDialog>
    ),
  },
  Sheet: {
    role: "dialog",
    Layer: ({ children, defaultOpen = false }: LayerProps) => (
      <Sheet defaultOpen={defaultOpen}>
        <SheetTrigger>Open</SheetTrigger>
        <SheetContent>
          <SheetTitle>Layer</SheetTitle>
          {children}
        </SheetContent>
      </Sheet>
    ),
  },
  Popover: {
    role: "dialog",
    Layer: ({ children, defaultOpen = false }: LayerProps) => (
      <Popover defaultOpen={defaultOpen}>
        <PopoverTrigger>Open</PopoverTrigger>
        <PopoverContent>
          <button>First</button>
          {children}
        </PopoverContent>
      </Popover>
    ),
  },
  "Dropdown Menu": {
    role: "menu",
    Layer: ({ defaultOpen = false }: LayerProps) => (
      <DropdownMenu defaultOpen={defaultOpen}>
        <DropdownMenuTrigger>Open</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Rename</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ),
  },
  Select: {
    role: "listbox",
    Layer: ({ defaultOpen = false }: LayerProps) => (
      <Format defaultValue="json" defaultOpen={defaultOpen} label="Open" />
    ),
  },
} as const;

function Format({
  label = "Format",
  ...props
}: Omit<React.ComponentProps<typeof Select>, "children"> & { label?: string }) {
  return (
    <Select {...props}>
      <SelectTrigger aria-label={label}>
        <SelectValue placeholder="Choose a format" />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectItem value="markdown">Markdown</SelectItem>
          {["json"].map((value) => (
            <SelectItem key={value} value={value}>
              JSON
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

const names = Object.keys(layers) as (keyof typeof layers)[];
const control = (name: string) => screen.getByText(name, { selector: "button" });
const escape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape", code: "Escape" });

async function open(trigger: HTMLElement, role: string) {
  trigger.focus();
  fireEvent.click(trigger);
  const layer = await screen.findByRole(role);
  await waitFor(() => expect(layer.contains(document.activeElement)).toBe(true));
  return layer;
}

async function choose(name: string) {
  const option = await screen.findByRole("option", { name });
  fireEvent.pointerDown(option);
  fireEvent.click(option);
  await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
}

/** The server HTML and the first browser render must agree. */
async function hydrates(page: React.ReactNode, check: () => Promise<unknown>) {
  const container = document.createElement("div");
  container.innerHTML = renderToString(page);
  document.body.append(container);
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const recovered = vi.fn();
  const root = hydrateRoot(container, page, { onRecoverableError: recovered });
  await check();
  expect(recovered).not.toHaveBeenCalled();
  expect(errors.mock.calls.filter(([text]) => /hydrat|did not match/i.test(String(text)))).toEqual([]);
  errors.mockRestore();
  root.unmount();
  container.remove();
}

describe.each(names)("%s", (name) => {
  const { Layer, role } = layers[name];
  const trigger = () => (name === "Select" ? screen.getByRole("combobox", { name: "Open" }) : control("Open"));

  it("takes the focus, and gives it back after Escape", async () => {
    render(<Layer />);
    await open(trigger(), role);
    escape();
    await waitFor(() => {
      expect(screen.queryByRole(role)).toBeNull();
      expect(document.activeElement).toBe(trigger());
    });
  });

  it("closes above a Dialog and leaves the Dialog open", async () => {
    render(
      <Dialog defaultOpen>
        <DialogContent>
          <DialogTitle>Below</DialogTitle>
          <Layer />
        </DialogContent>
      </Dialog>,
    );
    const below = await screen.findByRole("dialog", { name: "Below" });
    const own = trigger();
    own.focus();
    fireEvent.click(own);
    await waitFor(() => expect(below.contains(document.activeElement)).toBe(false));
    escape();
    await waitFor(() => expect(document.activeElement).toBe(own));
    expect(screen.getByRole("dialog", { name: "Below" })).toBe(below);
    escape();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("hydrates while it is open", async () => {
    await hydrates(<Layer defaultOpen />, () => screen.findByRole(role));
  });
});

describe.each(["Dialog", "Alert Dialog", "Sheet", "Popover"] as const)("a form in %s", (name) => {
  const { Layer, role } = layers[name];

  it("resets to its first values, and starts again after it closes", async () => {
    render(
      <Layer>
        <form>
          <input aria-label="Name" defaultValue="Alex" />
          <Format defaultValue="json" />
          <button type="reset">Reset</button>
        </form>
      </Layer>,
    );
    const field = () => screen.getByLabelText<HTMLInputElement>("Name");
    const format = () => screen.getByRole("combobox", { name: "Format" });
    await open(control("Open"), role);
    fireEvent.change(field(), { target: { value: "Sam" } });
    fireEvent.click(format());
    await choose("Markdown");
    expect(format().textContent).toBe("Markdown");
    fireEvent.click(control("Reset"));
    expect(field().value).toBe("Alex");
    expect(format().textContent).toBe("JSON");
    fireEvent.change(field(), { target: { value: "Sam" } });
    field().focus();
    escape();
    await waitFor(() => expect(screen.queryByRole(role)).toBeNull());
    await open(control("Open"), role);
    expect(field().value).toBe("Alex");
  });
});

it.each([
  ["Dialog", "dialog"],
  ["Alert Dialog", "alert-dialog"],
  ["Sheet", "sheet"],
] as const)("%s dims the dialog below it", async (name, slot) => {
  const { Layer, role } = layers[name];
  render(
    <Dialog defaultOpen>
      <DialogContent>
        <DialogTitle>Below</DialogTitle>
        <Layer />
      </DialogContent>
    </Dialog>,
  );
  await screen.findByRole("dialog", { name: "Below" });
  const before = document.querySelectorAll(`[data-slot="${slot}-overlay"]`).length;
  fireEvent.click(control("Open"));
  await screen.findByRole(role, { name: "Layer" });
  expect(document.querySelectorAll(`[data-slot="${slot}-overlay"]`)).toHaveLength(before + 1);
});

it("Alert Dialog starts at Cancel and ignores a press outside", async () => {
  const { Layer } = layers["Alert Dialog"];
  render(<Layer />);
  await open(control("Open"), "alertdialog");
  await waitFor(() => expect(document.activeElement).toBe(control("Cancel")));
  fireEvent.pointerDown(document.body);
  fireEvent.click(document.body);
  expect(screen.getByRole("alertdialog")).toBeTruthy();
});

it("Dropdown Menu goes back to the first choice after the form resets", async () => {
  function Choice() {
    const [value, setValue] = React.useState("a");
    return (
      <form onReset={() => setValue("a")}>
        <DropdownMenu>
          <DropdownMenuTrigger>Open</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuRadioGroup value={value} onValueChange={setValue}>
              <DropdownMenuRadioItem value="a">Newest</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="b">Oldest</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <button type="reset">Reset</button>
      </form>
    );
  }
  render(<Choice />);
  await open(control("Open"), "menu");
  fireEvent.click(screen.getByRole("menuitemradio", { name: "Oldest" }));
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  fireEvent.click(control("Reset"));
  await open(control("Open"), "menu");
  expect(screen.getByRole("menuitemradio", { name: "Newest" }).getAttribute("aria-checked")).toBe("true");
});

describe("Select", () => {
  it("shows the label of its value, or the placeholder", () => {
    const { rerender } = render(<Format value="json" />);
    const trigger = screen.getByRole("combobox");
    expect(trigger.textContent).toBe("JSON");
    rerender(<Format value="" />);
    expect(trigger.textContent).toBe("Choose a format");
  });

  it("sends its value in a form, and gives only the value to `onValueChange`", async () => {
    const onValueChange = vi.fn();
    const { container } = render(
      <form>
        <Format name="format" value="markdown" onValueChange={onValueChange} />
      </form>,
    );
    const form = container.querySelector("form")!;
    expect(new FormData(form).get("format")).toBe("markdown");
    fireEvent.click(screen.getByRole("combobox"));
    await choose("JSON");
    expect(onValueChange.mock.calls).toEqual([["json"]]);
  });

  it("closes in a Drawer and leaves the Drawer open", async () => {
    const onDrawerClose = vi.fn();
    render(
      <Drawer open onOpenChange={onDrawerClose}>
        <DrawerContent aria-describedby={undefined}>
          <DrawerTitle>New task</DrawerTitle>
          <Format defaultValue="json" />
        </DrawerContent>
      </Drawer>,
    );
    const drawer = await screen.findByRole("dialog", { name: "New task" });
    const trigger = within(drawer).getByRole("combobox");
    const list = await open(trigger, "listbox");
    // The Drawer blocks the rest of the page, so the list must be inside it.
    expect(drawer.contains(list)).toBe(true);
    escape();
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    expect(onDrawerClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);
  });
});

describe("Tooltip", () => {
  const Hint = ({ defaultOpen = false }) => (
    <TooltipProvider delayDuration={0}>
      <Tooltip defaultOpen={defaultOpen}>
        <TooltipTrigger render={<button>Desk</button>} />
        <TooltipContent>Open Desk</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );

  it("opens on focus, keeps the focus, and closes alone above a Dialog", async () => {
    render(
      <Dialog defaultOpen>
        <DialogContent>
          <DialogTitle>Below</DialogTitle>
          <Hint />
        </DialogContent>
      </Dialog>,
    );
    await screen.findByRole("dialog", { name: "Below" });
    fireEvent.keyDown(document.body, { key: "Tab" });
    control("Desk").focus();
    expect(await screen.findByRole("tooltip")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Desk", description: "Open Desk" }));
    escape();
    await waitFor(() => expect(screen.queryByText("Open Desk")).toBeNull());
    expect(screen.getByRole("dialog", { name: "Below" })).toBeTruthy();
    expect(document.activeElement).toBe(control("Desk"));
  });

  it("does not submit or reset the form around it", () => {
    const onChange = vi.fn((event: React.SyntheticEvent) => event.preventDefault());
    render(
      <form onSubmit={onChange} onReset={onChange}>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger>Desk</TooltipTrigger>
            <TooltipContent>Open Desk</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </form>,
    );
    fireEvent.click(control("Desk"));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("hydrates while it is open", async () => {
    await hydrates(<Hint defaultOpen />, () => screen.findByText("Open Desk"));
  });
});
