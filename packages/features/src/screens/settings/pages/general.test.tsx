// @vitest-environment jsdom
import { PlatformProvider, createBrowserPlatform, type LaunchAtLoginStatus, type PlatformKind } from "@duckbot/data";
import { focusManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../../app/config";
import { MemoryNavigation, Providers, USER, fakeClient, fakeStorage, stubDom } from "../test-utils";
import { GeneralPage } from "./general";

let deviceZone = "Asia/Jakarta";
vi.mock("@duckbot/domain", async (original) => ({
  ...(await original<typeof import("@duckbot/domain")>()),
  deviceTimeZone: () => deviceZone,
}));

beforeAll(stubDom);
beforeEach(() => void (deviceZone = "Asia/Jakarta"));
afterEach(cleanup);

function open({
  updateMe = vi.fn(async (_body: object): Promise<unknown> => ({})),
  storage = fakeStorage(),
  kind = "web" as PlatformKind,
  launchAtLogin = null as null | Parameters<typeof launch>[0],
} = {}) {
  let user = { ...USER, theme: "system" };
  const applyTheme = vi.fn();
  const me = vi.fn(async () => ({ user, bots: [], hasModelKey: true }));
  const save = async (body: object) => {
    await updateMe(body);
    user = { ...user, ...body };
    return user;
  };
  const view = render(
    <Providers client={fakeClient({ me, updateMe: save })}>
      <PlatformProvider
        platform={{
          ...createBrowserPlatform(),
          kind,
          applyTheme,
          launchAtLogin: launchAtLogin && launch(launchAtLogin),
        }}
      >
        <MemoryNavigation initial="/?settings=general">
          <FeaturesRoot config={{ storage }}>
            <GeneralPage />
          </FeaturesRoot>
        </MemoryNavigation>
      </PlatformProvider>
    </Providers>,
  );
  return { ...view, updateMe, storage, applyTheme, setUser: (next: object) => void (user = { ...user, ...next }) };
}
const launch = (l: { status: () => Promise<LaunchAtLoginStatus>; [k: string]: () => Promise<unknown> }) => ({
  setEnabled: vi.fn(async () => {}),
  openSettings: vi.fn(async () => {}),
  ...(l as object as { status: () => Promise<LaunchAtLoginStatus> }),
});
const theme = (name: string) => screen.getByRole("radio", { name });
const checked = (el: HTMLElement) => el.getAttribute("aria-checked") === "true";
const focusApp = () => act(async () => focusManager.onFocus());

describe("Theme", () => {
  it("shows three pictures, paints the choice at once, and saves it", async () => {
    const t = open();
    const group = await screen.findByRole("radiogroup", { name: "Theme" });
    expect(within(group).getAllByRole("radio")).toHaveLength(3);
    expect(checked(theme("System"))).toBe(true);
    fireEvent.click(theme("Dark"));
    await waitFor(() => expect(checked(theme("Dark"))).toBe(true));
    expect(t.applyTheme).toHaveBeenLastCalledWith("dark");
    expect(t.updateMe).toHaveBeenCalledWith({ theme: "dark" });
  });

  it("goes back after a failed save, and one Toast tries again", async () => {
    const updateMe = vi.fn(async (_body: object): Promise<unknown> => ({}));
    updateMe.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const t = open({ updateMe });
    await screen.findByRole("radiogroup", { name: "Theme" });
    fireEvent.click(theme("Light"));
    expect(await screen.findByText("Couldn’t save the theme")).toBeTruthy();
    expect(screen.getByText("Check your connection.")).toBeTruthy();
    expect(checked(theme("System"))).toBe(true);
    expect(t.applyTheme).toHaveBeenLastCalledWith("system");
    const again = screen.getAllByRole("button", { name: "Try again" });
    expect(again).toHaveLength(1);
    fireEvent.click(again[0]!);
    await waitFor(() => expect(checked(theme("Light"))).toBe(true));
    expect(updateMe).toHaveBeenCalledTimes(2);
  });

  it("shows a choice from another Surface when the User comes back", async () => {
    const t = open();
    await screen.findByRole("radiogroup", { name: "Theme" });
    t.setUser({ theme: "dark" });
    await focusApp();
    await waitFor(() => expect(checked(theme("Dark"))).toBe(true));
    expect(t.applyTheme).toHaveBeenLastCalledWith("dark");
  });
});

describe("Chat", () => {
  it.each([
    ["MacIntel", "⌘ Enter"],
    ["Win32", "Ctrl Enter"],
    ["Linux x86_64", "Ctrl Enter"],
  ])("shows the send key of %s and saves the choice", async (platform, label) => {
    vi.stubGlobal("navigator", { ...navigator, platform, userAgent: navigator.userAgent });
    try {
      const t = open();
      expect(await screen.findByText("Shift + Enter adds a new line")).toBeTruthy();
      expect(checked(screen.getByRole("radio", { name: "Enter" }))).toBe(true);
      fireEvent.click(screen.getByRole("radio", { name: label }));
      expect(await screen.findByText("Enter adds a new line")).toBeTruthy();
      expect(t.updateMe).toHaveBeenCalledExactlyOnceWith({ sendWith: "mod-enter" });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("does not show Send with in the mobile app", async () => {
    open({ kind: "mobile" });
    expect(await screen.findByRole("switch", { name: "Advanced Mode" })).toBeTruthy();
    expect(screen.queryByText("Send with")).toBeNull();
  });

  // The client refuses each other call, so this also shows that no Policy and no Bot changes.
  it("saves Advanced Mode in the account and nowhere else", async () => {
    const t = open();
    const toggle = await screen.findByRole("switch", { name: "Advanced Mode" });
    expect(checked(toggle)).toBe(false);
    fireEvent.click(toggle);
    await waitFor(() => expect(checked(toggle)).toBe(true));
    expect(t.updateMe.mock.calls).toEqual([[{ advancedMode: true }]]);
  });

  it.each([
    ["Send with", () => screen.getByRole("radio", { name: /(⌘|Ctrl) Enter/ })],
    ["Advanced Mode", () => screen.getByRole("switch", { name: "Advanced Mode" })],
  ])("brings the old %s back after a failed save, and one Toast tries again", async (name, control) => {
    const updateMe = vi.fn(async (_body: object): Promise<unknown> => ({}));
    updateMe.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    open({ updateMe });
    await screen.findByText("Send with");
    fireEvent.click(control());
    expect(await screen.findByText(`Couldn’t save ${name}`)).toBeTruthy();
    expect(checked(control())).toBe(false);
    const again = screen.getAllByRole("button", { name: "Try again" });
    expect(again).toHaveLength(1);
    fireEvent.click(again[0]!);
    await waitFor(() => expect(checked(control())).toBe(true));
    expect(updateMe).toHaveBeenCalledTimes(2);
  });
});

describe("Time zone", () => {
  it("finds a city by name and saves its zone", async () => {
    const t = open();
    const trigger = await screen.findByRole("combobox", { name: "Time zone" });
    expect(trigger.textContent).toContain("Jakarta (GMT+7)");
    fireEvent.click(trigger);
    const search = await screen.findByPlaceholderText("Search a city");
    fireEvent.change(search, { target: { value: "nowhere" } });
    expect(await screen.findByText("No city found")).toBeTruthy();
    fireEvent.change(search, { target: { value: "osaka" } });
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["TokyoGMT+9"]);
    fireEvent.click(options[0]!);
    await waitFor(() => expect(t.updateMe).toHaveBeenCalledWith({ timezone: "Asia/Tokyo" }));
    expect(await screen.findByText("Tokyo (GMT+9)")).toBeTruthy();
  });

  it("changes nothing before `Use`", async () => {
    deviceZone = "Asia/Tokyo";
    const t = open();
    expect(await screen.findByText("You are in Tokyo now")).toBeTruthy();
    expect(screen.getByText("Routines still run on Jakarta time.")).toBeTruthy();
    expect(t.updateMe).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Use Tokyo" }));
    await waitFor(() => expect(t.updateMe).toHaveBeenCalledWith({ timezone: "Asia/Tokyo" }));
    await waitFor(() => expect(screen.queryByText("You are in Tokyo now")).toBeNull());
  });

  it("hides the notice after `Keep` until the zone of the device changes again", async () => {
    deviceZone = "Asia/Tokyo";
    const first = open();
    fireEvent.click(await screen.findByRole("button", { name: "Keep Jakarta" }));
    expect(screen.queryByText("You are in Tokyo now")).toBeNull();
    expect(first.updateMe).not.toHaveBeenCalled();
    cleanup();

    open({ storage: first.storage });
    await screen.findByText("Jakarta (GMT+7)");
    expect(screen.queryByText("You are in Tokyo now")).toBeNull();
    deviceZone = "Europe/London";
    await focusApp();
    expect(await screen.findByText("You are in London now")).toBeTruthy();
    deviceZone = "Asia/Tokyo";
    await focusApp();
    expect(await screen.findByText("You are in Tokyo now")).toBeTruthy();
  });
});

describe("Open at login", () => {
  it("does not show outside the Desktop app", async () => {
    open();
    await screen.findByText("Jakarta (GMT+7)");
    expect(screen.queryByText("Open at login")).toBeNull();
  });

  it("shows and changes the state of the system", async () => {
    let on = false;
    const setEnabled = vi.fn(async (...args: unknown[]) => void (on = args[0] as boolean));
    open({
      launchAtLogin: { status: async () => ({ state: on ? "on" : "off", system: "macOS" }), setEnabled },
    });
    const toggle = await screen.findByRole("switch", { name: "Open at login" });
    await waitFor(() => expect(toggle.hasAttribute("data-disabled")).toBe(false));
    expect(checked(toggle)).toBe(false);
    fireEvent.click(toggle);
    await waitFor(() => expect(setEnabled).toHaveBeenCalledWith(true));
    await waitFor(() => expect(checked(toggle)).toBe(true));
    // The User turns it off in the system settings.
    on = false;
    await focusApp();
    await waitFor(() => expect(checked(toggle)).toBe(false));
  });

  it("gives the reason and `Open settings` when the system blocks it", async () => {
    const openSettings = vi.fn(async () => {});
    open({ launchAtLogin: { status: async () => ({ state: "blocked", system: "macOS" }), openSettings } });
    expect(await screen.findByText("macOS turned this off")).toBeTruthy();
    expect(screen.queryByRole("switch", { name: "Open at login" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open settings" }));
    expect(openSettings).toHaveBeenCalledTimes(1);
  });
});
