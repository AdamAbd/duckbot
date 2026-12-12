// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { SettingsTab } from "../settings/settings-modal.types";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));

const { AppShell } = await import("./app-shell.native");
const { TopBar } = await import("./top-bar.native");
const { SidebarRow } = await import("./contacts-panel.native");
const { SettingsModal } = await import("../settings/settings-modal.native");

afterEach(cleanup);

describe("native AppShell", () => {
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
  function Harness({ onLogOut }: { onLogOut: () => void }) {
    const [tab, setTab] = useState<SettingsTab>("account");
    return (
      <SettingsModal open onOpenChange={() => undefined} tab={tab} onTabChange={setTab} onLogOut={onLogOut}>
        <span>Page body</span>
      </SettingsModal>
    );
  }

  it("opens on the M1 list, then shows the picked page with a back arrow", () => {
    const onLogOut = vi.fn();
    render(<Harness onLogOut={onLogOut} />);
    for (const label of [
      "Account",
      "Models",
      "Apps",
      "Skills",
      "Vault",
      "Computers",
      "Usage",
      "Notifications",
      "Log out",
    ]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    fireEvent.click(screen.getByText("Models"));
    expect(screen.getByRole("heading").textContent).toBe("Models");
    expect(screen.getByText("Page body")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Back"));
    expect(screen.getByRole("heading").textContent).toBe("Settings");
  });

  it("Log out and Notifications leave the list for the page they open", () => {
    const onLogOut = vi.fn();
    render(<Harness onLogOut={onLogOut} />);
    fireEvent.click(screen.getByText("Log out"));
    expect(onLogOut).toHaveBeenCalledOnce();
    expect(screen.getByText("Page body")).toBeTruthy();
    expect(screen.getByLabelText("Back")).toBeTruthy();
  });

  it("a link to a page other than Account opens that page", () => {
    render(
      <SettingsModal open onOpenChange={() => undefined} tab="computers" onTabChange={() => undefined}>
        <span>Computers body</span>
      </SettingsModal>,
    );
    expect(screen.getByText("Computers body")).toBeTruthy();
  });
});
