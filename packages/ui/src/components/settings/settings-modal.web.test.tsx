// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu.web";
import { Sheet, SheetContent, SheetTitle } from "../ui/sheet.web";
import { SettingsModal } from "./settings-modal.web";

afterEach(cleanup);

const escape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape", code: "Escape" });

function Settings({ onClose, children }: { onClose: () => void; children?: ReactNode }) {
  return (
    <SettingsModal open onOpenChange={(open) => !open && onClose()} tab="account" onTabChange={() => {}}>
      {children}
    </SettingsModal>
  );
}

it("names the dialog and closes it with Escape and Close", async () => {
  const onClose = vi.fn();
  render(<Settings onClose={onClose} />);
  const dialog = await screen.findByRole("dialog", {
    name: "Account",
    description: "Your sign-in and how Duck Bot shows time.",
  });
  await waitFor(() => expect(document.activeElement?.textContent).toBe("Account"));
  expect(dialog.contains(document.activeElement)).toBe(true);
  escape();
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(onClose).toHaveBeenCalledTimes(2);
});

it("starts at the open tab", async () => {
  render(<SettingsModal open onOpenChange={() => {}} tab="vault" onTabChange={() => {}} />);
  await waitFor(() => expect(document.activeElement?.textContent).toBe("Vault"));
});

it("closes only the open menu with Escape", async () => {
  const onClose = vi.fn();
  render(
    <Settings onClose={onClose}>
      <DropdownMenu>
        <DropdownMenuTrigger>Options</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Remove</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </Settings>,
  );
  fireEvent.keyDown(await screen.findByRole("button", { name: "Options" }), { key: "Enter" });
  await screen.findByRole("menuitem", { name: "Remove" });
  escape();
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  expect(onClose).not.toHaveBeenCalled();
  escape();
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("brings the focus back when it moves to the page behind", async () => {
  render(
    <>
      <button type="button">Account menu</button>
      <Settings onClose={() => {}} />
    </>,
  );
  await waitFor(() => expect(document.activeElement?.textContent).toBe("Account"));
  screen.getByRole("button", { name: "Account menu", hidden: true }).focus();
  expect(document.activeElement?.textContent).toBe("Account");
});

// jsdom has no `inert`, so apps/web/e2e/settings-dialog.e2e.ts checks the focus of this case in a browser.
it("closes above a Sheet and leaves the Sheet open", async () => {
  const onSheetClose = vi.fn();
  const onClose = vi.fn();
  const page = (settings: boolean) => (
    <>
      <Sheet open onOpenChange={onSheetClose}>
        <SheetContent aria-describedby={undefined}>
          <SheetTitle>Bot settings</SheetTitle>
        </SheetContent>
      </Sheet>
      {settings ? <Settings onClose={onClose} /> : null}
    </>
  );
  const { rerender } = render(page(false));
  const sheet = screen.getByRole("dialog", { name: "Bot settings" });
  rerender(page(true));
  await screen.findByRole("dialog", { name: "Account" });
  expect(sheet.inert).toBe(true);
  const models = screen.getByRole("button", { name: "Models" });
  fireEvent.pointerDown(models);
  fireEvent.click(models);
  escape();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onSheetClose).not.toHaveBeenCalled();
  rerender(page(false));
  expect(sheet.inert).toBe(false);
});
