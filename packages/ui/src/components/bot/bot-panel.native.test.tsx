// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));

const { BotPanel } = await import("./bot-panel.native");
const { Drawer, DrawerContent } = await import("../ui/drawer.native");

afterEach(cleanup);

it("shows the Bot and its tabs in a drawer without ×, and a page with Back", () => {
  const onViewChange = vi.fn();
  const onBack = vi.fn();
  const drawer = (page: boolean) => (
    <Drawer open onOpenChange={() => {}}>
      <DrawerContent>
        <BotPanel
          bot="Code Bot"
          character="code-bot"
          view="profile"
          onViewChange={onViewChange}
          {...(page ? { drillIn: { title: "Models", onBack } } : {})}
        >
          <span>Body</span>
        </BotPanel>
      </DrawerContent>
    </Drawer>
  );
  const { rerender } = render(drawer(false));
  expect(screen.getByText("Code Bot").className).toContain("font-semibold");
  // The page behind the drawer is the only `Close`.
  expect(screen.getAllByLabelText("Close")).toHaveLength(1);
  fireEvent.click(screen.getByRole("tab", { name: "Policy" }));
  expect(onViewChange).toHaveBeenCalledWith("policy");
  rerender(drawer(true));
  expect(screen.getByText("Models")).toBeTruthy();
  expect(screen.queryByRole("tab")).toBeNull();
  fireEvent.click(screen.getByLabelText("Back"));
  expect(onBack).toHaveBeenCalledOnce();
});
