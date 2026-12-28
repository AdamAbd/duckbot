// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));
vi.mock("@rn-primitives/separator", () => ({ Root: () => null }));
vi.mock("../ui/sonner.native", () => ({ Toaster: () => null }));

const { SettingsModal } = await import("./settings-modal.native");

afterEach(cleanup);

it("shows the bottom bar with a page, and not with the list of tabs", () => {
  const modal = (showIndex: boolean) => (
    <SettingsModal
      open
      onOpenChange={() => {}}
      groups={[{ label: "Bots", tabs: [{ value: "models", label: "Models", icon: null }] }]}
      tab="models"
      onTabChange={() => {}}
      showIndex={showIndex}
      bottomBar={<span>Search and add</span>}
    >
      <span>Page</span>
    </SettingsModal>
  );
  const { rerender } = render(modal(false));
  const page = screen.getByText("Page");
  expect(
    page.compareDocumentPosition(screen.getByText("Search and add")) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  rerender(modal(true));
  expect(screen.queryByText("Search and add")).toBeNull();
});
