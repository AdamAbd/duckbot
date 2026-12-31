// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

/** The system bar of Android: about 24 with gestures, 48 with three buttons. */
const phone = vi.hoisted(() => ({ insets: { top: 24, bottom: 24, left: 0, right: 0 } }));

vi.mock("react-native", async () => {
  const mock = await import("../../test/rn-mock.native");
  return {
    ...mock,
    // The keyboard moves only what is in this element.
    KeyboardAvoidingView: ({ children }: { children?: ReactNode }) => <div data-testid="keyboard">{children}</div>,
    Pressable: ({ hitSlop, ...props }: Record<string, unknown>) => (
      <mock.Pressable {...props} data-slop={JSON.stringify(hitSlop)} />
    ),
  };
});
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children, edges }: { children?: ReactNode; edges: string[] }) => (
    <div data-edges={edges.join()}>{children}</div>
  ),
  useSafeAreaInsets: () => phone.insets,
}));

vi.mock("@rn-primitives/avatar", () => ({
  Root: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Image: ({ source }: { source: { uri: string } }) => <img src={source.uri} alt="" />,
  Fallback: () => null,
}));

const { AppShell, PageContent } = await import("./app-shell.native");
const { MobileAccountButton, MobileCreateMenu, MobileTabBar } = await import("./mobile-shell.native");
const { TopBar } = await import("./top-bar.native");

beforeEach(() => {
  phone.insets = { top: 24, bottom: 24, left: 0, right: 0 };
});
afterEach(cleanup);

it("shows Desk, Chats, Tasks, and Routines, and only the active tab has a name", () => {
  const go = vi.fn();
  const { rerender } = render(<MobileTabBar active="chats" onNavigate={go} />);
  const tabs = () => screen.getAllByRole("tab");
  expect(tabs().map((t) => t.getAttribute("aria-label"))).toEqual(["Desk", "Chats", "Tasks", "Routines"]);
  expect(tabs().map((t) => t.textContent)).toEqual(["", "Chats", "", ""]);
  expect(screen.getByText("Chats").className).toContain("text-sm");
  expect(screen.getByText("Chats").className).toContain("font-semibold");
  expect(tabs().map((t) => t.getAttribute("aria-selected"))).toEqual(["false", "true", "false", "false"]);
  for (const tab of tabs()) fireEvent.click(tab);
  expect(go.mock.calls.flat()).toEqual(["desk", "chats", "tasks", "routines"]);
  rerender(<MobileTabBar active="routines" />);
  expect(tabs().map((t) => t.textContent)).toEqual(["", "", "", "Routines"]);
});

it("Desk shows how many items need the User, and nothing at zero", () => {
  const { rerender } = render(<MobileTabBar active="chats" deskCount={3} />);
  expect(screen.getByLabelText("Desk, 3 items need you").textContent).toBe("3");
  rerender(<MobileTabBar active="chats" deskCount={120} />);
  expect(screen.getByLabelText("Desk, 120 items need you").textContent).toBe("99+");
  rerender(<MobileTabBar active="chats" deskCount={0} />);
  expect(screen.getByLabelText("Desk").textContent).toBe("");
});

it("opens each item of the + menu", async () => {
  const create = vi.fn(),
    apps = vi.fn();
  render(<MobileCreateMenu onNew={create} onConnectApps={apps} />);
  for (const name of ["New Bot", "New group", "New channel", "Connect apps"]) {
    fireEvent.click(screen.getByLabelText("New"));
    fireEvent.click(await screen.findByText(name));
    expect(screen.queryByRole("dialog")).toBeNull();
  }
  expect(create.mock.calls).toEqual([["bot"], ["group"], ["channel"]]);
  expect(apps).toHaveBeenCalledOnce();
});

it("Android Back closes the + menu and selects nothing", async () => {
  const create = vi.fn();
  render(<MobileCreateMenu onNew={create} />);
  fireEvent.click(screen.getByLabelText("New"));
  fireEvent.keyDown(await screen.findByText("New Bot"), { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(create).not.toHaveBeenCalled();
});

it.each([
  ["iPhone home indicator", 34],
  ["gesture navigation", 24],
  ["three-button navigation", 48],
])("with %s, the tab bar and the end of the page stay above the system bar", (_name, bottom) => {
  phone.insets.bottom = bottom;
  render(
    <AppShell sidebar={null} topBar={<TopBar title="Desk" />} tabBar={<MobileTabBar active="desk" />}>
      <PageContent>
        <span>Last item</span>
      </PageContent>
    </AppShell>,
  );
  expect(screen.getByTestId("keyboard").parentElement!.style.paddingBottom).toBe("0px");
  const place = screen.getByRole("tablist").parentElement!.parentElement!;
  expect(parseInt(place.style.paddingBottom)).toBe(bottom + 6);
  // The space after the last item: the tab bar (52) and all below it.
  const end = screen.getByText("Last item").parentElement!.nextElementSibling as HTMLElement;
  expect(parseInt(end.style.height)).toBe(bottom + 6 + 52);
});

it("the keyboard does not move the tab bar, and a page with a Composer has no tab bar", () => {
  const page = (composer?: ReactNode) => (
    <AppShell sidebar={null} tabBar={<MobileTabBar active="chats" />} composer={composer}>
      <span>Page</span>
    </AppShell>
  );
  const { rerender } = render(page());
  expect(within(screen.getByTestId("keyboard")).queryByRole("tablist")).toBeNull();
  expect(screen.getByRole("tablist")).toBeTruthy();
  rerender(page(<textarea aria-label="Message" />));
  expect(within(screen.getByTestId("keyboard")).getByLabelText("Message")).toBeTruthy();
  expect(screen.queryByRole("tablist")).toBeNull();
  const frame = screen.getByTestId("keyboard").parentElement!;
  expect(frame.style.paddingTop).toBe("24px");
  expect(frame.style.paddingBottom).toBe("24px");
});

/** The number of a Tailwind size class (`h-11` is 44). */
const px = (className: string, names: string) =>
  4 * Number(new RegExp(`(?:^| )(?:${names})-([\\d.]+)(?= |$)`).exec(className)?.[1]);

it("each control has a touch area of 48 or more", async () => {
  render(
    <>
      <MobileAccountButton initials="AA" />
      <MobileTabBar active="chats" />
      <MobileCreateMenu />
      <TopBar onBack={vi.fn()} />
    </>,
  );
  const areas = (names: string) =>
    screen.getAllByRole(names).map((el) => {
      const slop = { top: 0, bottom: 0, left: 0, right: 0, ...JSON.parse(el.dataset["slop"] ?? "{}") };
      return [
        px(el.className, "size|h") + slop.top + slop.bottom,
        px(el.className, "size|w|min-w") + slop.left + slop.right,
      ];
    });
  for (const tab of screen.getAllByRole("tab")) expect(px(tab.className, "min-w")).toBeGreaterThanOrEqual(48);
  const all = [...areas("button"), ...areas("tab")];
  expect(all).toHaveLength(8);
  for (const [height, width] of all) {
    expect(height).toBeGreaterThanOrEqual(48);
    expect(width).toBeGreaterThanOrEqual(48);
  }
  fireEvent.click(screen.getByLabelText("New"));
  const item = (await screen.findByText("New group")).closest("button")!;
  expect(px(item.className, "h|min-h")).toBeGreaterThanOrEqual(48);
});

it("lets the raised create menu grow when Connect apps wraps at a large font size", async () => {
  render(<MobileCreateMenu />);
  fireEvent.click(screen.getByLabelText("New"));
  const label = await screen.findByText("Connect apps");
  const row = label.closest("button")!;
  expect(row.classList.contains("min-h-13")).toBe(true);
  expect(row.classList.contains("h-13")).toBe(false);
  expect(label.closest(".bg-raised")).toBeTruthy();
});

it("the account picture shows in place of the initials", () => {
  const { rerender, container } = render(<MobileAccountButton initials="AA" />);
  expect(screen.getByText("AA")).toBeTruthy();
  rerender(<MobileAccountButton initials="AA" picture="data:image/png;base64,AA" />);
  expect(container.innerHTML).toContain("data:image/png;base64,AA");
});

it("opens the Thread above its Composer and returns to the Channel with Back", async () => {
  const { ThreadPanel } = await import("../chat/thread-panel.native");
  const close = vi.fn();
  render(
    <ThreadPanel channel="#pricing-desk" onClose={close} composer="Reply">
      <span>Last reply</span>
    </ThreadPanel>,
  );
  expect(screen.getByText("pricing-desk")).toBeTruthy();
  expect(screen.getByText("Last reply").closest(".justify-end")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(close).toHaveBeenCalledOnce();
});
