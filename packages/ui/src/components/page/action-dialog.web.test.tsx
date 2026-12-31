// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu.web";
import type { ActionDialogProps } from "./action-dialog.types";
import { ActionDialog } from "./action-dialog.web";

function phone(matches: boolean) {
  const listeners = new Set<() => void>();
  const query = {
    matches,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  };
  vi.stubGlobal("matchMedia", () => query);
  /** The window crosses 768 px. */
  return (next: boolean) =>
    act(() => {
      query.matches = next;
      for (const listener of listeners) listener();
    });
}
beforeEach(() => phone(false));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const save = (props = {}) => ({ label: "Save", loadingLabel: "Saving…", onAction: () => {}, ...props });
const names = () => screen.getAllByRole("button").map((b) => b.textContent);
function show(props: Partial<ActionDialogProps> = {}) {
  const onOpenChange = vi.fn();
  render(<ActionDialog open onOpenChange={onOpenChange} title="Rename" primaryAction={save()} {...props} />);
  return onOpenChange;
}

describe("on a wide screen", () => {
  it("uses a raised circular Close button on a wide action dialog", () => {
    show({ wide: true });
    const close = screen.getByRole("button", { name: "Close" });
    expect(close.dataset["variant"]).toBe("outline");
    expect(close.dataset["size"]).toBe("icon");
    expect(close.classList.contains("rounded-full")).toBe(true);
    expect(screen.getByRole("dialog").classList.contains("gap-4")).toBe(true);
  });

  it("is a dialog with Cancel, then the main action, then ×", () => {
    const onOpenChange = show({ description: "Only you see it.", error: "Could not save." });
    expect(screen.getByRole("dialog", { name: "Rename", description: "Only you see it." })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("Could not save.");
    expect(names()).toEqual(["Cancel", "Save", "Close"]);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onOpenChange.mock.calls).toEqual([[false], [false]]);
  });

  it("has a red button only for `danger`, and starts at Cancel", async () => {
    show({ danger: true });
    expect(screen.getByRole("alertdialog", { name: "Rename" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save" }).dataset["variant"]).toBe("danger");
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Cancel"));
    cleanup();
    show();
    expect(screen.getByRole("button", { name: "Save" }).dataset["variant"]).toBe("default");
  });

  it("does not lock an action of the caller while the main action shows Loading", () => {
    const onAction = vi.fn();
    show({ primaryAction: save({ loading: true }), secondaryAction: { label: "Open chat", onAction } });
    fireEvent.click(screen.getByRole("button", { name: "Open chat" }));
    expect(onAction).toHaveBeenCalledOnce();
  });

  it("shows no buttons without an action", () => {
    show({ primaryAction: undefined });
    expect(names()).toEqual(["Close"]);
  });
});

it("is a drawer without × on a phone, with the main action first and the focus inside", async () => {
  phone(true);
  show();
  const drawer = screen.getByRole("dialog", { name: "Rename" });
  expect(drawer.dataset["slot"]).toBe("drawer-content");
  expect(names()).toEqual(["Save", "Cancel"]);
  await waitFor(() => expect(drawer.contains(document.activeElement)).toBe(true));
});

it.each([
  ["dialog", false],
  ["drawer", true],
])("the %s waits for the answer while the main action shows Loading", (_, matches) => {
  phone(matches);
  const onAction = vi.fn();
  const onOpenChange = show({ primaryAction: save({ loading: true, onAction }) });
  for (const button of screen.getAllByRole("button")) fireEvent.click(button);
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Cancel" }).disabled).toBe(true);
  expect(onAction).not.toHaveBeenCalled();
  expect(onOpenChange).not.toHaveBeenCalled();
});

/** jsdom reads the closing animation of Vaul, but never ends it. */
function endDrawerAnimation() {
  const drawer = document.querySelector('[data-slot="drawer-content"]');
  if (!drawer) return;
  const animationName = getComputedStyle(drawer).animationName;
  fireEvent(drawer, Object.assign(new Event("animationend", { bubbles: true }), { animationName }));
}

describe("focus return", () => {
  function Page({ menu }: { menu: boolean }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        {menu ? (
          <DropdownMenu>
            <DropdownMenuTrigger>Options</DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => setOpen(true)}>Rename</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <button type="button" onClick={() => setOpen(true)}>
            Options
          </button>
        )}
        <ActionDialog open={open} onOpenChange={setOpen} title="Rename" primaryAction={save()}>
          <input autoFocus aria-label="Name" />
        </ActionDialog>
      </>
    );
  }

  it.each([
    ["button", false, false],
    ["menu", true, false],
    ["button, from a drawer", false, true],
  ])("goes to the %s that opened it", async (_, menu, matches) => {
    phone(matches);
    render(<Page menu={menu} />);
    const opener = screen.getByRole("button", { name: "Options" });
    opener.focus();
    if (menu) {
      fireEvent.click(opener);
      const item = await screen.findByRole("menuitem", { name: "Rename" });
      item.focus();
      fireEvent.click(item);
    } else fireEvent.click(opener);
    expect(await screen.findByLabelText("Name")).toBe(document.activeElement);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    endDrawerAnimation();
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it.each([
    ["narrow", false],
    ["wide", true],
  ])("goes to the button when the window becomes %s while it is open", async (_, startsAsDrawer) => {
    const resize = phone(startsAsDrawer);
    render(<Page menu={false} />);
    const opener = screen.getByRole("button", { name: "Options" });
    opener.focus();
    fireEvent.click(opener);
    const slot = () => document.activeElement?.closest('[role="dialog"]')?.getAttribute("data-slot");
    await waitFor(() => expect(slot()).toBe(startsAsDrawer ? "drawer-content" : "dialog-content"));
    resize(!startsAsDrawer);
    await waitFor(() => expect(slot()).toBe(startsAsDrawer ? "dialog-content" : "drawer-content"));
    // The old form gives no late focus to the page.
    await act(() => new Promise((done) => setTimeout(done, 30)));
    expect(slot()).toBe(startsAsDrawer ? "dialog-content" : "drawer-content");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    endDrawerAnimation();
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it("goes to the new button when the page draws it again while the dialog is open", async () => {
    function Moving({ place }: { place: string }) {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button key={place} type="button" aria-label="Add secret" onClick={() => setOpen(true)} />
          <ActionDialog open={open} onOpenChange={setOpen} title="Add secret" primaryAction={save()} />
        </>
      );
    }
    const view = render(<Moving place="top" />);
    const first = screen.getByRole("button", { name: "Add secret" });
    first.focus();
    fireEvent.click(first);
    await screen.findByRole("dialog");
    view.rerender(<Moving place="bottom" />);
    expect(first.isConnected).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add secret" })));
  });
});
