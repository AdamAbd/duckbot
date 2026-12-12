// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { AppShell, AppSidebar } from "./app-shell.web";
import { ContactsPanel } from "./contacts-panel.web";

afterEach(cleanup);

it("keeps one Desktop toggle in the title bar when the contacts panel closes", () => {
  const toggle = vi.fn();
  const shell = (open: boolean) => (
    <AppShell
      sidebar={
        <AppSidebar
          desktop="macos"
          rail={<nav />}
          onToggle={toggle}
          panel={open ? <ContactsPanel sections={[]} /> : null}
        />
      }
    >
      Chat
    </AppShell>
  );
  const { rerender } = render(shell(true));
  const hide = screen.getByRole("button", { name: "Hide sidebar" });
  expect(hide.parentElement?.dataset.slot).toBe("desktop-titlebar");
  expect(screen.getByText("Duck Bot").hasAttribute("data-tauri-drag-region")).toBe(true);
  expect(screen.getByRole("button", { name: "Search" })).toBeTruthy();
  fireEvent.click(hide);
  rerender(shell(false));
  expect(screen.queryByRole("button", { name: "Search" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show sidebar" }));
  expect(toggle).toHaveBeenCalledTimes(2);
});

it("keeps the web toggle in the contacts panel", () => {
  render(<AppSidebar rail={<nav />} panel={<ContactsPanel sections={[]} onCollapse={vi.fn()} />} />);
  expect(screen.queryByText("Duck Bot")).toBeNull();
  expect(screen.getByRole("button", { name: "Hide sidebar" }).closest('[data-slot="contacts-panel"]')).toBeTruthy();
});
