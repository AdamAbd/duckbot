// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { AppShell, RightPanel } from "./app-shell.web";
import type { AppSidebarProps } from "./app-sidebar.types";
import { AppSidebar } from "./app-sidebar.web";
import { UsageRingButton } from "./usage.web";
import { UserMenu } from "./user-menu.web";

let narrow = false;
beforeEach(() => {
  narrow = false;
  vi.stubGlobal("matchMedia", () => ({
    matches: narrow,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ROWS: Pick<AppSidebarProps, "pinned" | "recent"> = {
  pinned: [{ id: "chief", kind: "bot", name: "Chief of Staff" }],
  recent: [
    { id: "research", kind: "bot", name: "Research Bot" },
    { id: "launch", kind: "group", name: "Launch team" },
    { id: "pricing", kind: "channel", name: "pricing-desk", preview: "New renewal terms" },
  ],
};

function Shell(props: AppSidebarProps) {
  const [open, setOpen] = useState(props.open ?? true);
  const change = (value: boolean) => {
    setOpen(value);
    props.onOpenChange?.(value);
  };
  return (
    <AppShell sidebar={<AppSidebar {...ROWS} {...props} open={open} onOpenChange={change} />}>
      <button type="button">Page control</button>
    </AppShell>
  );
}
const button = (name: string) => screen.getByRole("button", { name });
const work = () => screen.getByText("Page control").closest('[data-slot="app-shell"] > div')!;

it("has the order of the feature pages, and Tab goes through it", async () => {
  render(
    <Shell
      active="chats"
      user={<UserMenu name="Alex Adams" email="a@example.com" initials="AA" />}
      usage={<UsageRingButton ringLimits={[0.5]} bots="1 run today" onOpenUsage={vi.fn()} />}
    />,
  );
  const order = [
    "Hide sidebar",
    "Chat",
    "Desk",
    "Tasks",
    "Routines",
    "Search or ask",
    "New Bot, Group or Channel",
    "Chief of Staff",
    "Research Bot",
    "Launch team",
    "pricing-desk",
    "Connect apps",
    "Account menu",
    "Usage",
    "Settings",
    "Page control",
  ];
  for (const name of order) {
    await userEvent.tab();
    const focused = document.activeElement!;
    expect(focused.getAttribute("aria-label") ?? focused.textContent).toContain(name);
    if (name !== "Page control") expect(focused.classList).toContain("focus-line");
  }
  expect(within(screen.getByRole("region", { name: "Pinned" })).getAllByRole("button")).toHaveLength(1);
  expect(within(screen.getByRole("region", { name: "Recent" })).getAllByRole("button")).toHaveLength(3);
});

it("shows the name of the active destination only", () => {
  render(<Shell active="tasks" />);
  expect(button("Tasks").textContent).toBe("Tasks");
  expect(button("Tasks").getAttribute("aria-current")).toBe("page");
  expect(button("Chat").textContent).toBe("");
  expect(button("Chat").getAttribute("aria-current")).toBeNull();
});

it("counts the Desk items that need the User, without a badge at zero", () => {
  const { rerender } = render(<AppSidebar deskCount={3} />);
  expect(button("Desk, 3 items need you").textContent).toBe("3");
  // The dark count of the rows, not a quiet label.
  expect(button("Desk, 3 items need you").querySelector("[data-slot=count-badge]")).toBeTruthy();
  rerender(<AppSidebar deskCount={1} />);
  expect(button("Desk, 1 item needs you")).toBeTruthy();
  rerender(<AppSidebar deskCount={0} />);
  expect(button("Desk").textContent).toBe("");
});

it("hides and shows on web, and the focus stays on the button", async () => {
  const onOpenChange = vi.fn();
  render(<Shell onOpenChange={onOpenChange} />);
  button("Hide sidebar").focus();
  await userEvent.keyboard("{Enter}");
  expect(onOpenChange).toHaveBeenLastCalledWith(false);
  expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();
  expect(document.activeElement).toBe(button("Show sidebar"));
  await userEvent.keyboard("{Enter}");
  expect(onOpenChange).toHaveBeenLastCalledWith(true);
  expect(screen.getByRole("navigation", { name: "Main" })).toBeTruthy();
});

describe.each(["macos", "standard"] as const)("the %s title bar", (desktop) => {
  it.each([true, false])("moves the window and holds the one toggle (open: %s)", (open) => {
    render(<Shell desktop={desktop} open={open} />);
    const bar = document.querySelector<HTMLElement>('[data-slot="desktop-titlebar"]')!;
    const toggle = button(open ? "Hide sidebar" : "Show sidebar");
    expect(bar.contains(toggle)).toBe(true);
    // Tauri moves the window only from an element with this attribute, not from its children.
    expect(bar.hasAttribute("data-tauri-drag-region")).toBe(true);
    expect(screen.getByText("Duck Bot").hasAttribute("data-tauri-drag-region")).toBe(true);
    expect(toggle.hasAttribute("data-tauri-drag-region")).toBe(false);
    // The macOS window buttons end at 72 px (`trafficLightPosition` in tauri.conf.json).
    expect(bar.classList.contains("pl-[88px]")).toBe(desktop === "macos");
    // Without the sidebar, the bar goes over the full window and the page starts below it.
    expect(bar.classList.contains("absolute")).toBe(!open);
    expect(document.querySelector('[data-slot="app-sidebar"]')?.getAttribute("data-collapsed")).toBe(
      open ? null : "desktop",
    );
  });
});

describe("in a narrow window", () => {
  beforeEach(() => void (narrow = true));

  it("starts hidden, opens over the page, and does not change the remembered choice", async () => {
    const onOpenChange = vi.fn();
    render(<Shell onOpenChange={onOpenChange} />);
    expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();
    expect(work().hasAttribute("inert")).toBe(false);
    await userEvent.click(button("Show sidebar"));
    expect(screen.getByRole("navigation", { name: "Main" })).toBeTruthy();
    expect(work().hasAttribute("inert")).toBe(true);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("closes with Escape and a click on the page, and the focus goes back", async () => {
    render(<Shell />);
    await userEvent.click(button("Show sidebar"));
    button("Connect apps").focus();
    await userEvent.keyboard("{Escape}");
    expect(document.activeElement).toBe(button("Show sidebar"));
    expect(work().hasAttribute("inert")).toBe(false);
    await userEvent.click(button("Show sidebar"));
    fireEvent.click(document.querySelector('[data-slot="sidebar-backdrop"]')!);
    expect(button("Show sidebar")).toBeTruthy();
  });

  it("closes with Escape when no control has the focus, and does not open again by itself", async () => {
    const { rerender } = render(<Shell />);
    await userEvent.click(button("Show sidebar"));
    (document.activeElement as HTMLElement).blur();
    await userEvent.keyboard("{Escape}");
    expect(button("Show sidebar")).toBeTruthy();
    await userEvent.click(button("Show sidebar"));
    narrow = false;
    rerender(<Shell active="desk" />);
    narrow = true;
    rerender(<Shell active="desk" />);
    expect(button("Show sidebar")).toBeTruthy();
  });

  it("closes only the open menu with the first Escape", async () => {
    render(<Shell user={<UserMenu name="Alex Adams" email="a@example.com" initials="AA" />} />);
    await userEvent.click(button("Show sidebar"));
    fireEvent.click(button("Account menu"));
    fireEvent.keyDown(await screen.findByRole("menuitem", { name: "Log out" }), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(button("Hide sidebar")).toBeTruthy();
  });

  it.each(["Tasks", "Launch team"])("closes after the choice of %s", async (name) => {
    const go = vi.fn();
    render(
      <Shell
        onNavigate={go}
        recent={[{ id: "launch", kind: "group", name: "Launch team", onSelect: () => go("launch") }]}
      />,
    );
    await userEvent.click(button("Show sidebar"));
    await userEvent.click(button(name));
    expect(go).toHaveBeenCalledOnce();
    expect(button("Show sidebar")).toBeTruthy();
  });

  it("closes when a new conversation opens under it", async () => {
    const page = (active: boolean) => <AppSidebar recent={[{ id: "new", kind: "bot", name: "New Bot", active }]} />;
    const { rerender } = render(page(false));
    await userEvent.click(button("Show sidebar"));
    rerender(page(true));
    expect(button("Show sidebar")).toBeTruthy();
  });
});

it("shows one solid work panel on the canvas, with the right panel as a second panel", () => {
  render(
    <AppShell sidebar={<AppSidebar />} rightPanel={<RightPanel title="Thread">Replies</RightPanel>}>
      Chat
    </AppShell>,
  );
  const panel = screen.getByRole("main");
  const thread = screen.getByRole("heading", { name: "Thread" }).closest("aside")!;
  expect(panel.closest('[data-slot="app-shell"]')?.classList).toContain("bg-sidebar");
  expect(panel.classList).toContain("bg-background");
  expect(thread.classList).toContain("bg-background");
  expect(thread.parentElement).toBe(panel.parentElement);
});

it("a row says its status, time, and unread count in words", () => {
  render(
    <AppSidebar
      recent={[
        {
          id: "1",
          kind: "bot",
          name: "A",
          preview: "Needs your Approval",
          status: "approval",
          time: "09:41",
          unread: 2,
        },
        { id: "2", kind: "channel", name: "b", preview: "Text", time: "Mon", unread: 0 },
      ]}
    />,
  );
  const [first, second] = within(screen.getByRole("region", { name: "Recent" })).getAllByRole("button");
  expect(button("A, 09:41, Needs your Approval, 2 unread messages")).toBe(first);
  for (const text of ["09:41", "Needs your Approval", "2 unread messages"])
    expect(within(first!).getByText(text)).toBeTruthy();
  expect(screen.getByText("Needs your Approval").className).toContain("text-warning");
  expect(second!.textContent).toBe("bMonText");
});

it("a right panel takes focus, steps back with Escape, then closes and returns focus", async () => {
  function Panels() {
    const [step, setStep] = useState<"Work" | "Computer" | null>(null);
    return (
      <>
        <button type="button" onClick={() => setStep("Work")}>
          Show work
        </button>
        {step ? (
          <RightPanel
            title={step}
            keyboard={{ page: step, onEscape: () => setStep(step === "Computer" ? "Work" : null) }}
            onClose={() => setStep(null)}
            {...(step === "Computer" ? { onBack: () => setStep("Work") } : {})}
          >
            {step === "Work" ? (
              <button type="button" onClick={() => setStep("Computer")}>
                Open computer
              </button>
            ) : null}
          </RightPanel>
        ) : null}
      </>
    );
  }
  render(<Panels />);
  const opener = button("Show work");
  opener.focus();
  await userEvent.keyboard("{Enter}");
  expect(document.activeElement).toBe(screen.getByRole("complementary", { name: "Work" }));
  await userEvent.tab();
  expect(document.activeElement).toBe(button("Close"));
  await userEvent.tab();
  await userEvent.keyboard("{Enter}");
  expect(document.activeElement).toBe(screen.getByRole("complementary", { name: "Computer" }));
  await userEvent.keyboard("{Escape}");
  expect(screen.getByRole("complementary", { name: "Work" })).toBeTruthy();
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("complementary")).toBeNull();
  expect(document.activeElement).toBe(opener);
});

it("Escape leaves a panel with a draft open when it has no keyboard handler", async () => {
  const close = vi.fn();
  render(
    <RightPanel title="Task" onClose={close}>
      <input aria-label="Labels" defaultValue="New label" />
    </RightPanel>,
  );
  const field = screen.getByRole("textbox");
  field.focus();
  await userEvent.keyboard("{Escape}");
  expect(close).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(field);
});
