// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu.web";
import { Drawer, DrawerContent, DrawerTitle } from "../ui/drawer.web";
import { Sheet, SheetContent, SheetTitle } from "../ui/sheet.web";
import type { SettingsModalGroup } from "./settings-modal.types";
import { SettingsModal } from "./settings-modal.web";

const GROUPS: SettingsModalGroup[] = [
  { label: "You", tabs: [{ value: "account", label: "Account", description: "Your sign-in.", icon: null }] },
  {
    label: "Bots",
    tabs: [
      { value: "models", label: "Models", icon: null },
      { value: "apps", label: "Apps", icon: null, status: "4 connected", attention: "1 needs sign-in" },
      { value: "vault", label: "Vault", icon: null, status: "3 secrets" },
    ],
  },
];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const escape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape", code: "Escape" });

function Settings({ onClose, children }: { onClose: () => void; children?: ReactNode }) {
  return (
    <SettingsModal
      open
      onOpenChange={(open) => !open && onClose()}
      groups={GROUPS}
      search={{ query: "", onQueryChange: () => {}, results: [], onSelect: () => {} }}
      tab="account"
      onTabChange={() => {}}
    >
      {children}
    </SettingsModal>
  );
}

it("names the dialog and closes it with Escape and Close", async () => {
  const onClose = vi.fn();
  render(<Settings onClose={onClose} />);
  const dialog = await screen.findByRole("dialog", {
    name: "Account",
    description: "Your sign-in.",
  });
  await waitFor(() => expect(document.activeElement?.textContent).toBe("Account"));
  expect(dialog.contains(document.activeElement)).toBe(true);
  escape();
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(onClose).toHaveBeenCalledTimes(2);
});

it("starts at the open tab", async () => {
  render(<SettingsModal open onOpenChange={() => {}} groups={GROUPS} tab="vault" onTabChange={() => {}} />);
  await waitFor(() => expect(document.activeElement?.textContent).toBe("Vault"));
});

it("puts Back first and Close last in the header of a detail page", async () => {
  const props = { open: true, onOpenChange: () => {}, groups: GROUPS, tab: "vault", onTabChange: () => {} };
  const header = () => {
    const title = screen.getByRole("heading", { level: 2 });
    return [...title.parentElement!.children].map((e) => e.getAttribute("aria-label") ?? e.textContent);
  };
  const { rerender } = render(<SettingsModal {...props} action={{ label: "Add secret" }} />);
  await screen.findByRole("dialog");
  expect(header()).toEqual(["Vault", "Add secret", "Close"]);
  rerender(<SettingsModal {...props} title="One key" description="Used by one Bot." onBack={() => {}} />);
  expect(header()).toEqual(["Back", "One key", "Close"]);
  expect(screen.getByRole("dialog", { name: "One key", description: "Used by one Bot." })).toBeTruthy();
});

it("moves the focus with the list and the page in a narrow window", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  function Phone() {
    const [tab, setTab] = useState("");
    return (
      <SettingsModal
        open
        onOpenChange={() => {}}
        groups={GROUPS}
        tab={tab || "account"}
        onTabChange={setTab}
        showIndex={!tab}
        onShowIndex={() => setTab("")}
      />
    );
  }
  try {
    render(<Phone />);
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Close"));
    expect(screen.getByRole("button", { name: "Vault 3 secrets" })).toBeTruthy();
    const apps = screen.getByRole("button", { name: "Apps 1 needs sign-in" });
    apps.focus();
    fireEvent.click(apps);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Back");
    expect(screen.getByRole("dialog", { name: "Apps" })).toBeTruthy();
    fireEvent.click(document.activeElement!);
    expect(document.activeElement?.textContent).toBe("Apps1 needs sign-in");
  } finally {
    vi.unstubAllGlobals();
  }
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
  fireEvent.click(await screen.findByRole("button", { name: "Options" }));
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

// The Sheet is a Base UI dialog beside Settings. The Drawer is a Radix UI layer, so Settings pauses it with `inert`.
// jsdom has no `inert`: apps/web/e2e/settings-dialog.e2e.ts checks the focus in a browser.
it.each([
  ["Sheet", Sheet, SheetContent, SheetTitle, false],
  ["Drawer", Drawer, DrawerContent, DrawerTitle, true],
] as const)("closes above a %s and leaves it open", async (_, Root, Content, Title, inert) => {
  const onLowerClose = vi.fn();
  const onClose = vi.fn();
  const page = (settings: boolean) => (
    <>
      <Root open onOpenChange={onLowerClose}>
        <Content aria-describedby={undefined}>
          <Title>Bot settings</Title>
        </Content>
      </Root>
      {settings ? <Settings onClose={onClose} /> : null}
    </>
  );
  const { rerender } = render(page(false));
  const lower = await screen.findByRole("dialog", { name: "Bot settings" });
  rerender(page(true));
  await screen.findByRole("dialog", { name: "Account" });
  expect(Boolean(lower.inert)).toBe(inert);
  const models = screen.getByRole("button", { name: "Models" });
  fireEvent.pointerDown(models);
  fireEvent.click(models);
  escape();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onLowerClose).not.toHaveBeenCalled();
  rerender(page(false));
  expect(Boolean(lower.inert)).toBe(false);
  escape();
  expect(onLowerClose).toHaveBeenCalledTimes(1);
});

// Settings takes the focus one frame after it opens. A fast Escape still starts in the Sheet.
it("closes above a Sheet when the focus is still in the Sheet", async () => {
  const onLowerClose = vi.fn();
  const onClose = vi.fn();
  const page = (settings: boolean) => (
    <>
      <Sheet open onOpenChange={onLowerClose}>
        <SheetContent aria-describedby={undefined}>
          <SheetTitle>Bot settings</SheetTitle>
        </SheetContent>
      </Sheet>
      {settings ? <Settings onClose={onClose} /> : null}
    </>
  );
  const { rerender } = render(page(false));
  const lower = await screen.findByRole("dialog", { name: "Bot settings" });
  rerender(page(true));
  await screen.findByRole("dialog", { name: "Account" });
  fireEvent.keyDown(lower, { key: "Escape", code: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onLowerClose).not.toHaveBeenCalled();
});

it("keeps the bottom bar below the page, outside its scroll area", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  render(
    <SettingsModal
      open
      onOpenChange={() => {}}
      groups={GROUPS}
      tab="models"
      onTabChange={() => {}}
      showIndex={false}
      bottomBar={<input aria-label="Search models" />}
    >
      <p>Page</p>
    </SettingsModal>,
  );
  const bar = (await screen.findByLabelText("Search models")).closest('[data-slot="action-bar"]')!;
  expect(bar.contains(screen.getByText("Page"))).toBe(false);
  expect(screen.getByText("Page").compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

describe("Search settings", () => {
  const FOUND = [{ id: "vault/Secrets", label: "Secrets", tab: "Vault", icon: null }];
  function Searchable({ onClose = () => {}, children }: { onClose?: () => void; children?: ReactNode }) {
    const [tab, setTab] = useState("");
    const [query, setQuery] = useState("");
    return (
      <SettingsModal
        open
        onOpenChange={(open) => !open && onClose()}
        groups={GROUPS}
        tab={tab || "account"}
        onTabChange={setTab}
        showIndex={!tab}
        onShowIndex={() => setTab("")}
        search={{
          query,
          onQueryChange: setQuery,
          results: query === "secret" ? FOUND : [],
          onSelect: () => setTab("vault"),
        }}
      >
        {children}
      </SettingsModal>
    );
  }
  const field = () => screen.getByRole<HTMLInputElement>("searchbox", { name: "Search settings" });
  const type = (value: string) => fireEvent.change(field(), { target: { value } });
  /** The browser puts the character in the field only when nothing prevents the key. */
  const slash = (init = {}) => fireEvent.keyDown(document.activeElement!, { key: "/", ...init });

  it("replaces the tabs with the results, clears them with the first Escape, and closes with the second", async () => {
    const onClose = vi.fn();
    render(<Searchable onClose={onClose} />);
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Account"));
    // The field shows its key while it is empty.
    expect(screen.getByText("/")).toBeTruthy();
    type("secret");
    expect(screen.queryByText("/")).toBeNull();
    expect(screen.queryByRole("button", { name: "Models" })).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("1 setting found");
    const result = screen.getByRole("button", { name: /Secrets\s*Vault/ });
    result.focus();
    fireEvent.click(result);
    expect(screen.getByRole("dialog", { name: "Vault" })).toBeTruthy();
    escape();
    expect(onClose).not.toHaveBeenCalled();
    expect(field().value).toBe("");
    expect(document.activeElement).toBe(field());
    expect(screen.getByRole("button", { name: "Models" })).toBeTruthy();
    escape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows an empty state without a match", async () => {
    render(<Searchable />);
    await screen.findByRole("dialog");
    type("zzz");
    expect(screen.getByText("No settings found")).toBeTruthy();
  });

  it("moves the focus to the field with `/`, except from a field, a shortcut, or a menu", async () => {
    render(
      <Searchable>
        <input aria-label="Name" />
        <DropdownMenu>
          <DropdownMenuTrigger>Options</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem>Remove</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </Searchable>,
    );
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Account"));
    expect(slash({ metaKey: true })).toBe(true);
    expect(document.activeElement).not.toBe(field());
    expect(slash()).toBe(false);
    expect(document.activeElement).toBe(field());
    expect(slash()).toBe(true);
    screen.getByLabelText("Name").focus();
    expect(slash()).toBe(true);
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
    fireEvent.click(screen.getByRole("button", { name: "Options" }));
    const item = await screen.findByRole("menuitem", { name: "Remove" });
    item.focus();
    slash();
    expect(document.activeElement).not.toBe(field());
  });

  it("closes a menu first and keeps the search text", async () => {
    render(
      <Searchable>
        <DropdownMenu>
          <DropdownMenuTrigger>Options</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem>Remove</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </Searchable>,
    );
    await screen.findByRole("dialog");
    type("secret");
    fireEvent.click(screen.getByRole("button", { name: "Options" }));
    await screen.findByRole("menuitem", { name: "Remove" });
    escape();
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(field().value).toBe("secret");
  });

  it("opens a separate page in a narrow window, and moves the focus with it", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    render(<Searchable />);
    const bar = await screen.findByRole("button", { name: "Search settings" });
    expect(screen.queryByRole("searchbox")).toBeNull();
    fireEvent.click(bar);
    expect(screen.getByRole("dialog", { name: "Search" })).toBeTruthy();
    expect(document.activeElement).toBe(field());
    expect(screen.getByText("Find a setting by name, such as Theme.")).toBeTruthy();
    type("secret");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("dialog", { name: "Settings" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Search settings" }));
    fireEvent.click(document.activeElement!);
    expect(field().value).toBe("");
    type("secret");
    fireEvent.click(screen.getByRole("button", { name: /Secrets\s*Vault/ }));
    expect(screen.getByRole("dialog", { name: "Vault" })).toBeTruthy();
    // Back of the page goes to the list.
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("dialog", { name: "Settings" })).toBeTruthy();
  });
});
