// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import type { CatalogProps } from "./catalog.types";
import { Catalog, CatalogCard, CatalogSection } from "./catalog.web";

let narrow = false;
beforeEach(() => {
  narrow = false;
  vi.stubGlobal("matchMedia", () => ({ matches: narrow, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** A catalog that is not Apps: its own cards, categories and button. */
function Bots(props: Partial<CatalogProps>) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  return (
    <Catalog
      search={search}
      onSearchChange={setSearch}
      searchLabel="Search Bots"
      names={["Writer", "Planner", "Tester", "Reader"].map((label) => ({ label }))}
      categories={[{ id: "writing", label: "Writing" }]}
      category={category}
      onCategoryChange={setCategory}
      add={{ label: "Make a Bot", onAction: () => {} }}
      {...props}
    >
      <CatalogSection title={search ? `Found ${search}` : (category ?? "All Bots")}>
        <CatalogCard media={null} title="Writer card" description="Writes" />
      </CatalogSection>
    </Catalog>
  );
}
const names = () => document.querySelector<HTMLElement>('[data-slot="catalog-names"]');

it("takes the cards, the categories and the button of another catalog", () => {
  const onAction = vi.fn();
  render(<Bots add={{ label: "Make a Bot", onAction }} />);
  fireEvent.click(screen.getByRole("button", { name: "Writing" }));
  expect(screen.getByRole("button", { name: "Writing" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("heading", { name: "writing" })).toBeTruthy();
  expect(within(screen.getByRole("list")).getByText("Writer card")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Make a Bot" }));
  expect(onAction).toHaveBeenCalledOnce();
});

it("replaces the names and the categories while the search is open, and moves the focus", () => {
  render(<Bots />);
  fireEvent.click(screen.getByRole("button", { name: "Writing" }));
  fireEvent.click(screen.getByRole("button", { name: "Search Bots" }));
  const field = screen.getByRole("searchbox", { name: "Search Bots" });
  expect(document.activeElement).toBe(field);
  expect(names()).toBeNull();
  expect(screen.queryByRole("group", { name: "Categories" })).toBeNull();
  // The filter that the User no longer sees is off.
  expect(screen.getByRole("heading", { name: "All Bots" })).toBeTruthy();
  fireEvent.change(field, { target: { value: "wri" } });
  fireEvent.click(screen.getByRole("button", { name: "Close search" }));
  expect(names()).toBeTruthy();
  expect(screen.getByRole("heading", { name: "All Bots" })).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Search Bots" }));
});

it("stops the names on touch, and hides them from a screen reader", () => {
  render(<Bots />);
  expect(screen.queryByRole("button", { name: "Planner" })).toBeNull();
  fireEvent.pointerDown(names()!, { pointerType: "mouse" });
  expect(names()!.hasAttribute("data-still")).toBe(false);
  fireEvent.pointerDown(names()!, { pointerType: "touch" });
  expect(names()!.hasAttribute("data-still")).toBe(true);
});

it("searches for a name that the User presses", () => {
  render(<Bots />);
  fireEvent.click(within(names()!).getAllByText("Planner")[0]!);
  expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe("Planner");
  expect(screen.getByRole("heading", { name: "Found Planner" })).toBeTruthy();
});

it("in a narrow window, has the search and the button below the scroll area", () => {
  narrow = true;
  const { container } = render(<Bots />);
  const [scroll, bar] = container.querySelector('[data-slot="catalog"]')!.children;
  expect(within(bar as HTMLElement).getByRole("searchbox")).toBeTruthy();
  expect(within(bar as HTMLElement).getByRole("button", { name: "Make a Bot" })).toBeTruthy();
  expect(within(scroll as HTMLElement).queryByRole("button", { name: "Search Bots" })).toBeNull();
  expect(within(scroll as HTMLElement).getByRole("group", { name: "Categories" })).toBeTruthy();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "w" } });
  expect(names()).toBeNull();
  expect(screen.queryByRole("group", { name: "Categories" })).toBeNull();
});

it("shows only gray shapes while it loads", () => {
  render(<Bots loading />);
  expect(screen.getByRole("progressbar", { name: "Loading" })).toBeTruthy();
  expect(screen.queryByText("Writer card")).toBeNull();
  expect(names()).toBeNull();
});

it("a card can open a page and have its own button", () => {
  const open = vi.fn();
  const connect = vi.fn();
  render(<CatalogCard media={null} title="Acme" onSelect={open} action={<button onClick={connect}>Connect</button>} />);
  fireEvent.click(screen.getByRole("button", { name: "Connect" }));
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Acme" }));
  expect(open).toHaveBeenCalledOnce();
  expect(connect).toHaveBeenCalledOnce();
});

it("shows a card without a picture", () => {
  const { container } = render(<CatalogCard title="Weekly report" description="By acme" onSelect={() => {}} />);
  expect(container.querySelector(".rounded-full")).toBeNull();
});
