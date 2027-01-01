// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useLayoutEffect, useState } from "react";
import { afterEach, expect, it, vi } from "vite-plus/test";

const motion = vi.hoisted(() => ({
  start: vi.fn(),
  stop: vi.fn(),
  changed: (_reduce: boolean) => {},
  initial: (_reduce: boolean) => {},
}));
vi.mock("react-native", async () => {
  const rn = await import("../../test/rn-mock.native");
  return {
    ...rn,
    View: ({ onLayout, ...props }: Record<string, unknown>) => {
      useLayoutEffect(() => {
        if (typeof onLayout === "function") onLayout({ nativeEvent: { layout: { width: 320 } } });
      }, [onLayout]);
      return <rn.View {...props} />;
    },
    AccessibilityInfo: {
      isReduceMotionEnabled: () =>
        new Promise<boolean>((resolve) => {
          motion.initial = resolve;
        }),
      addEventListener: (_event: string, onChange: (reduce: boolean) => void) => {
        motion.changed = onChange;
        return { remove: vi.fn() };
      },
    },
    Animated: { ...rn.Animated, loop: () => motion },
  };
});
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
  expect(screen.getByLabelText("Add custom MCP").querySelector("svg")?.getAttribute("class")).toContain("size-5");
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

it("exposes the selected category and gives each filter a 48 dp target", () => {
  const choose = vi.fn();
  render(
    <Catalog
      search=""
      searchLabel="Search Apps"
      onSearchChange={vi.fn()}
      categories={[{ id: "email", label: "Email" }]}
      category="email"
      onCategoryChange={choose}
    />,
  );
  const all = screen.getByRole("button", { name: "All" });
  expect(all.getAttribute("aria-selected")).toBe("false");
  expect(screen.getByRole("button", { name: "Email" }).getAttribute("aria-selected")).toBe("true");
  expect(screen.getByRole("button", { name: "Email" }).className).toContain("bg-track");
  expect(all.className).toContain("h-8");
  expect(all.parentElement?.parentElement?.className).toContain("-my-2.5");
  expect(all.classList.contains("min-w-12")).toBe(true);
  expect(all.parentElement!.classList.contains("py-2.5")).toBe(true);
  fireEvent.click(all);
  expect(choose).toHaveBeenCalledWith(null);
});

it("keeps reduced motion on when the earlier system answer arrives late", async () => {
  render(<Catalog search="" searchLabel="Search Apps" onSearchChange={vi.fn()} names={[{ label: "Mail" }]} />);
  act(() => motion.changed(true));
  await act(async () => motion.initial(false));
  expect(motion.start).not.toHaveBeenCalled();
  act(() => motion.changed(false));
  expect(motion.start).toHaveBeenCalledOnce();
  act(() => motion.changed(true));
  expect(motion.stop).toHaveBeenCalledOnce();
});
