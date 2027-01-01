// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));
vi.mock("@rn-primitives/separator", () => ({ Root: () => null }));
vi.mock("../ui/sonner.native", () => ({ Toaster: () => null }));

const { Icon } = await import("../../lib/rn");
const { RefreshCw } = await import("lucide-react-native");
const { SettingsModal } = await import("./settings-modal.native");

afterEach(cleanup);

it("shows the bottom bar with a page, and not with the list of tabs", () => {
  const modal = (showIndex: boolean) => (
    <SettingsModal
      open
      onOpenChange={() => {}}
      groups={[{ label: "Bots", tabs: [{ value: "models", label: "Models", icon: null }] }]}
      tab="models"
      narrowTitle="below"
      onTabChange={() => {}}
      showIndex={showIndex}
      bottomBar={<span>Search and add</span>}
    >
      <span>Page</span>
    </SettingsModal>
  );
  const { rerender } = render(modal(false));
  // An initial Model picker must mount above the Android Settings window (#271).
  expect(screen.queryByText("Page")).toBeNull();
  fireEvent.focus(screen.getByRole("dialog"));
  const page = screen.getByText("Page");
  expect(screen.getByRole("heading", { name: "Models" }).classList.contains("text-2xl")).toBe(true);
  expect(
    page.compareDocumentPosition(screen.getByText("Search and add")) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  rerender(modal(true));
  expect(screen.queryByText("Search and add")).toBeNull();
});

it("opens the search page from the bar below the list, and Back returns to the list", () => {
  const onSelect = vi.fn();
  const onClose = vi.fn();
  function Phone() {
    const [query, setQuery] = useState("");
    return (
      <SettingsModal
        open
        onOpenChange={onClose}
        groups={[{ label: "You", tabs: [{ value: "general", label: "General", icon: null }] }]}
        tab="account"
        onTabChange={() => {}}
        showIndex
        search={{
          query,
          onQueryChange: setQuery,
          results: query === "theme" ? [{ id: "general/Theme", label: "Theme", tab: "General", icon: null }] : [],
          onSelect,
        }}
      />
    );
  }
  render(<Phone />);
  const trigger = screen.getByRole("button", { name: "Search settings" });
  expect(trigger.className).toContain("bg-track");
  expect(trigger.className).not.toContain("border-input");
  const openSearch = () => fireEvent.click(screen.getByRole("button", { name: "Search settings" }));
  const type = (value: string) =>
    fireEvent.change(screen.getByRole("textbox", { name: "Search settings" }), { target: { value } });
  openSearch();
  expect(screen.getByText("Find a setting by name, such as Theme.")).toBeTruthy();
  type("zzz");
  expect(screen.getByText("No settings found")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByText("General")).toBeTruthy();
  // The old text is gone.
  openSearch();
  expect(screen.getByText("Find a setting by name, such as Theme.")).toBeTruthy();
  type("theme");
  fireEvent.click(screen.getByText("Theme"));
  expect(onSelect).toHaveBeenCalledWith("general/Theme");
});

it("keeps Refresh in a round button opposite Back", () => {
  const refresh = vi.fn();
  render(
    <SettingsModal
      open
      onOpenChange={vi.fn()}
      groups={[]}
      tab="usage"
      onTabChange={vi.fn()}
      actionVariant="icon"
      action={{ label: "Refresh", media: <Icon as={RefreshCw} />, onAction: refresh }}
    >
      <span>Limits</span>
    </SettingsModal>,
  );
  const button = screen.getByRole("button", { name: "Refresh" });
  expect(button.className).toContain("rounded-full");
  expect(button.querySelector("svg")?.getAttribute("class")).toContain("size-5");
  expect(screen.queryByText("Refresh")).toBeNull();
  fireEvent.click(button);
  expect(refresh).toHaveBeenCalledOnce();
});

it.each(["account", "general", "vault", "apps"])("puts the %s page title below Back", (tab) => {
  render(
    <SettingsModal
      open
      groups={[]}
      onOpenChange={vi.fn()}
      tab={tab}
      fill={tab === "apps"}
      title={tab}
      showIndex={false}
      onTabChange={vi.fn()}
    >
      <span>Content</span>
    </SettingsModal>,
  );
  expect(screen.getByRole("heading", { name: tab }).className).toContain("text-2xl");
});

it("moves a full-height catalog above the keyboard from the top of the screen", () => {
  render(
    <SettingsModal open onOpenChange={vi.fn()} groups={[]} tab="apps" onTabChange={vi.fn()} fill>
      <input aria-label="Search Apps" />
    </SettingsModal>,
  );
  const page = screen.getByRole("textbox").closest('[data-avoids-keyboard="true"]');
  expect(page?.contains(screen.getByRole("button", { name: "Back" }))).toBe(true);
});

it.each(["skills", "bots"])("keeps the %s count as tall as the round Back button", (tab) => {
  render(
    <SettingsModal
      open
      onOpenChange={vi.fn()}
      groups={[]}
      tab={tab}
      onTabChange={vi.fn()}
      fill={tab === "skills"}
      showIndex={false}
      action={{ label: "2 installed", onAction: vi.fn() }}
    >
      <span>Skills</span>
    </SettingsModal>,
  );
  const count = screen.getByRole("button", { name: "2 installed" });
  expect(count.className).toContain("h-11");
  expect(count.className).toContain("rounded-full");
});
