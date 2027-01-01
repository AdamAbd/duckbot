// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { SettingsModalGroup } from "../settings/settings-modal.types";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));
// Its ES module does not load in Node.
vi.mock("@rn-primitives/separator", () => ({ Root: () => null }));

const { AppShell } = await import("./app-shell.native");
const { TopBar } = await import("./top-bar.native");
const { AppSidebar, SidebarRow } = await import("./app-sidebar.native");
const { SettingsModal } = await import("../settings/settings-modal.native");

afterEach(cleanup);

describe("native AppShell", () => {
  it("filters chats and restores the list on close", () => {
    const rows = [
      { id: "1", kind: "channel", name: "Design" },
      { id: "2", kind: "channel", name: "Updates" },
    ] as const;
    const close = vi.fn();
    const { rerender } = render(<AppSidebar recent={rows} searching onCloseSearch={close} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "des" } });
    expect(screen.queryByText("Updates")).toBeNull();
    expect(screen.getByText("Design")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Close search"));
    expect(close).toHaveBeenCalledOnce();
    rerender(<AppSidebar recent={rows} />);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText("Updates")).toBeTruthy();
  });
  it.each([0, 2])("keeps the Chats title semibold with %i unread messages", (unread) => {
    render(<SidebarRow kind="bot" name="Research Bot" unread={unread} />);
    expect(screen.getByText("Research Bot").classList.contains("font-semibold")).toBe(true);
  });
  it("a row shows its status, time, and unread count", () => {
    render(<SidebarRow kind="bot" name="A" preview="Needs your Approval" status="approval" time="Mon" unread={120} />);
    for (const text of ["Needs your Approval", "Mon", "99+"]) expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getByLabelText("More than 99 unread messages")).toBeTruthy();
    expect(screen.getByText("A").closest("button")?.querySelector(".size-9")).toBeTruthy();
    expect(screen.getByText("Mon").className).toContain("leading-4");
    expect(screen.getByText("Needs your Approval").className).toContain("leading-[18px]");
  });
  it("Work and More share one pill", () => {
    const work = vi.fn(),
      more = vi.fn();
    render(<TopBar onWork={work} onMore={more} />);
    expect(screen.getByLabelText("Work").parentElement).toBe(screen.getByLabelText("More").parentElement);
    fireEvent.click(screen.getByLabelText("Work"));
    fireEvent.click(screen.getByLabelText("More"));
    expect(work).toHaveBeenCalledOnce();
    expect(more).toHaveBeenCalledOnce();
  });
  it("shows the view switch, one title and the actions of a page", () => {
    render(<TopBar title="Tasks" leading={<span>Views</span>} actions={<span>Add</span>} />);
    for (const text of ["Views", "Add"]) expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getAllByText("Tasks")).toHaveLength(1);
  });
  it("puts Back beside the pill, which shows the Model and opens the Bot Panel", () => {
    const back = vi.fn(),
      panel = vi.fn();
    render(
      <AppShell
        sidebar={null}
        topBar={
          <TopBar
            onBack={back}
            identity={{ name: "Chief of Staff", characters: ["chief-of-staff"], detail: "Opus 5.5", onSelect: panel }}
          />
        }
      >
        <span>Thread</span>
      </AppShell>,
    );
    expect(screen.queryByLabelText("Menu")).toBeNull();
    fireEvent.click(screen.getByLabelText("Back"));
    fireEvent.click(screen.getByLabelText("Chief of Staff, Opus 5.5"));
    expect(back).toHaveBeenCalledOnce();
    expect(panel).toHaveBeenCalledOnce();
  });
  it("a Group and a Channel show their name, and their pill is not a button", () => {
    render(
      <>
        <TopBar identity={{ name: "Launch team", characters: ["research-bot", "code-bot"], detail: "3 Bots" }} />
        <TopBar identity={{ name: "pricing-desk" }} />
      </>,
    );
    for (const text of ["Launch team", "3 Bots", "pricing-desk"]) expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("shows the avatar when the page has no Back", () => {
    const { rerender } = render(
      <AppShell sidebar={null} account={<span>AA</span>} topBar={<TopBar title="Desk" />}>
        <span>Page</span>
      </AppShell>,
    );
    expect(screen.getByText("AA")).toBeTruthy();
    rerender(
      <AppShell sidebar={null} account={<span>AA</span>} topBar={<TopBar title="Desk" onBack={vi.fn()} />}>
        <span>Page</span>
      </AppShell>,
    );
    expect(screen.queryByText("AA")).toBeNull();
    expect(screen.getByLabelText("Back")).toBeTruthy();
  });
});

describe("native Settings Sheet", () => {
  const row = (label: string, attention?: string) => ({ value: label.toLowerCase(), label, icon: null, attention });
  const GROUPS: SettingsModalGroup[] = [
    { label: "You", tabs: [row("Account"), row("Notifications"), row("Usage")] },
    { label: "Bots", tabs: [row("Models"), row("Apps", "1 needs sign-in"), row("Computers")] },
  ];

  function Harness({ onLogOut }: { onLogOut: () => void }) {
    const [tab, setTab] = useState("account");
    return (
      <SettingsModal
        open
        onOpenChange={() => undefined}
        groups={GROUPS}
        tab={tab}
        onTabChange={setTab}
        onLogOut={onLogOut}
      >
        <span>Page body</span>
      </SettingsModal>
    );
  }

  it("opens on the M1 list, then shows the picked page with a back arrow", () => {
    const onLogOut = vi.fn();
    render(<Harness onLogOut={onLogOut} />);
    for (const label of [
      "You",
      "Account",
      "Notifications",
      "Usage",
      "Bots",
      "Models",
      "Apps",
      "1 needs sign-in",
      "Computers",
      "Log out",
    ]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    fireEvent.focus(screen.getByRole("dialog"));
    fireEvent.click(screen.getByText("Models"));
    expect(screen.getByRole("heading").textContent).toBe("Models");
    expect(screen.queryByLabelText("Close")).toBeNull();
    expect(screen.getByText("Page body")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Back"));
    expect(screen.getAllByRole("heading")[0]!.textContent).toBe("Settings");
  });

  it("Log out calls sign-out directly without opening Account", () => {
    const onLogOut = vi.fn();
    render(<Harness onLogOut={onLogOut} />);
    fireEvent.click(screen.getByText("Log out"));
    expect(onLogOut).toHaveBeenCalledOnce();
    expect(screen.queryByText("Page body")).toBeNull();
    fireEvent.click(screen.getByText("Notifications"));
    expect(screen.getByLabelText("Back")).toBeTruthy();
  });

  it("a link to a page other than Account opens that page", () => {
    render(
      <SettingsModal open onOpenChange={() => undefined} groups={GROUPS} tab="computers" onTabChange={() => undefined}>
        <span>Computers body</span>
      </SettingsModal>,
    );
    expect(screen.getByText("Computers body")).toBeTruthy();
  });
});

it("announces a failed list and keeps other chats available on mobile", () => {
  const retry = vi.fn();
  render(
    <AppSidebar
      pending={[{ label: "Bots", retry }]}
      recent={[{ id: "one", kind: "channel", name: "Design" }]}
      searching
    />,
  );
  expect(screen.getByRole("alert").textContent).toBe("Couldn’t load Bots.");
  expect(screen.getByText("Design")).toBeTruthy();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "missing" } });
  expect(screen.queryByText("No matching chats")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again for Bots" }));
  expect(retry).toHaveBeenCalledOnce();
});

it("starts the mobile chat load on press before navigation", () => {
  const onIntent = vi.fn();
  const onSelect = vi.fn();
  render(<SidebarRow kind="bot" name="Research Bot" onIntent={onIntent} onSelect={onSelect} />);
  const button = screen.getByRole("button");
  fireEvent.pointerDown(button);
  expect(onIntent).toHaveBeenCalledOnce();
  expect(onSelect).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(onSelect).toHaveBeenCalledOnce();
});
