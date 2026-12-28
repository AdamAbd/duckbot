// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));

const { Catalog, CatalogCard, CatalogSection } = await import("./catalog.native");
afterEach(cleanup);

it("has the same states as web: categories, search, the button and a card", () => {
  const add = vi.fn();
  const open = vi.fn();
  function Page() {
    const [search, setSearch] = useState("");
    const [category, setCategory] = useState<string | null>(null);
    return (
      <Catalog
        search={search}
        onSearchChange={setSearch}
        searchLabel="Search Apps"
        names={[{ label: "Gmail" }]}
        categories={[{ id: "email", label: "Email" }]}
        category={category}
        onCategoryChange={setCategory}
        add={{ label: "Add custom MCP", onAction: add }}
      >
        <CatalogSection title={category ?? "Start here"}>
          <CatalogCard media={null} title="Acme" description="Custom, 2 tools" onSelect={open} />
        </CatalogSection>
      </Catalog>
    );
  }
  render(<Page />);
  fireEvent.click(screen.getByText("Email"));
  expect(screen.getByRole("heading", { name: "email" })).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Add custom MCP"));
  expect(add).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText("Acme"));
  expect(open).toHaveBeenCalledOnce();
  fireEvent.change(screen.getByLabelText("Search Apps"), { target: { value: "acme" } });
  expect(screen.queryByText("Email")).toBeNull();
  expect(screen.queryByText("Gmail")).toBeNull();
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
