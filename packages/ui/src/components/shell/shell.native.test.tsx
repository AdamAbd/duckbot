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
    render(
      <AppSidebar
        recent={[
          { id: "1", kind: "channel", name: "Design" },
          { id: "2", kind: "channel", name: "Updates" },
        ]}
      />,
    );
    fireEvent.click(screen.getByLabelText("Search"));
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "des" } });
    expect(screen.queryByText("Updates")).toBeNull();
    expect(screen.getByText("Design")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Close search"));
    expect(screen.getByText("Updates")).toBeTruthy();
  });
  it("opens each destination, and Desk says how many items need the User", () => {
    const go = vi.fn();
    render(<AppSidebar active="chats" deskCount={2} onNavigate={go} />);
    for (const name of ["Chat", "Desk, 2 items need you", "Tasks", "Routines"])
      fireEvent.click(screen.getByLabelText(name));
    expect(go.mock.calls.flat()).toEqual(["chats", "desk", "tasks", "routines"]);
  });
  it("+ opens a menu with one item for each kind", async () => {
    const create = vi.fn();
    render(<AppSidebar onNew={create} />);
    for (const name of ["New Bot", "New Group", "New Channel"]) {
      fireEvent.click(screen.getByLabelText("New Bot, Group or Channel"));
      fireEvent.click(await screen.findByText(name));
    }
    expect(create.mock.calls).toEqual([["bot"], ["group"], ["channel"]]);
  });
  it("a row shows its status, time, and unread count", () => {
    render(<SidebarRow kind="bot" name="A" preview="Needs your Approval" status="approval" time="Mon" unread={120} />);
    for (const text of ["Needs your Approval", "Mon", "99+"]) expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getByLabelText("More than 99 unread messages")).toBeTruthy();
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
    render(<TopBar title="Tasks" onMenu={vi.fn()} leading={<span>Views</span>} actions={<span>Add</span>} />);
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
  it("the Top Bar hamburger opens the sidebar drawer; picking a chat closes it", () => {
    const onSelect = vi.fn();
    render(
      <AppShell
        sidebar={<SidebarRow kind="bot" name="Research Bot" characters={["research-bot"]} onSelect={onSelect} />}
        topBar={
          <TopBar identity={{ name: "Chief of Staff", characters: ["chief-of-staff"] }} onMore={() => undefined} />
        }
      >
        <span>Thread</span>
      </AppShell>,
    );
    expect(screen.queryByText("Research Bot")).toBeNull();
    expect(screen.getByText("Chief of Staff")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Menu"));
    fireEvent.click(screen.getByText("Research Bot"));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(screen.queryByText("Research Bot")).toBeNull();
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
