// @vitest-environment jsdom
import { PlatformProvider, createBrowserPlatform, type BridgeStatus, type DesktopBridge } from "@duckbot/data";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { Providers, fakeClient, stubDom } from "../test-utils";
import { PairDesktop } from "../../computer";
import { ComputersPage } from "./computers";

beforeAll(stubDom);
afterEach(cleanup);

const EMPTY = {
  desktops: [],
  computer: { hasKey: false, status: "none" as const, computer: null, agents: [], checkedAt: null },
};

const STATUS: BridgeStatus = {
  paired: false,
  desktopId: null,
  deviceName: "Test Mac",
  connection: { state: "unpaired" },
  pairing: null,
  pairingError: null,
  folders: [],
  activeRuns: 0,
  apiOrigin: "http://localhost",
  protocol: 1,
};

function bridge(): DesktopBridge {
  return {
    status: vi.fn(async () => STATUS),
    pairStart: vi.fn(async () => STATUS),
    pairCancel: vi.fn(async () => STATUS),
    unpair: vi.fn(async () => STATUS),
    listFolders: vi.fn(async () => []),
    addFolder: vi.fn(async () => null),
    removeFolder: vi.fn(async () => true),
    listSessions: vi.fn(async () => []),
    stopAll: vi.fn(async () => ({ status: "paused" as const, stoppedRuns: [], server: "ok" as const })),
    onStatus: vi.fn(async () => () => undefined),
    onSession: vi.fn(async () => () => undefined),
  };
}

const noop = () => undefined;

/** The page with its `add=cloud` address in state. */
function Page() {
  const [add, setAdd] = useState(false);
  return <ComputersPage onPair={noop} addCloud={add} onAddCloud={setAdd} />;
}

describe("Settings > Computers page (G6, F2, F3)", () => {
  it("saves a masked Instabox key with its fixed binding and refreshes without creating a Computer", async () => {
    const saveSecret = vi.fn(async () => ({}));
    const getComputers = vi.fn(async () => ({
      ...EMPTY,
      computer: { ...EMPTY.computer, hasKey: saveSecret.mock.calls.length > 0 },
    }));
    const computerAction = vi.fn();
    const client = fakeClient({ getComputers, saveSecret, computerAction });
    render(
      <Providers client={client}>
        <Page />
      </Providers>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Connect" }));
    const field = screen.getByLabelText("Instabox API key");
    expect(field.getAttribute("type")).toBe("password");
    fireEvent.change(field, { target: { value: "test-only-key" } });
    fireEvent.click(screen.getByRole("button", { name: "Save key" }));
    await waitFor(() =>
      expect(saveSecret).toHaveBeenCalledWith({
        name: "INSTABOX_API_KEY",
        kind: "instabox-key",
        vendor: null,
        binding: { host: "api.instabox.sh", header: "x-api-key", scheme: "" },
        value: "test-only-key",
      }),
    );
    expect(await screen.findByRole("button", { name: "Create Computer" })).toBeTruthy();
    expect(getComputers).toHaveBeenLastCalledWith(true);
    expect(computerAction).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Instabox name or ID"), { target: { value: "  coba " } });
    fireEvent.click(screen.getByRole("button", { name: "Link Computer" }));
    await waitFor(() => expect(computerAction).toHaveBeenCalledWith({ action: "attach", machine: "coba" }));
  });

  it("Try again checks the same Computer and creates no second one, and a rejected key has only Fix", async () => {
    const computerAction = vi.fn();
    const box = { id: "cmp_1", name: "Test box", autoPauseMinutes: 30, createdAt: "2026-12-11T09:00:00.000Z" };
    let problem = "unreachable";
    const getComputers = vi.fn(async () => ({
      ...EMPTY,
      computer: { ...EMPTY.computer, hasKey: true, status: "error", problem, computer: box },
    }));
    render(
      <Providers client={fakeClient({ getComputers, computerAction })}>
        <ComputersPage onPair={noop} />
      </Providers>,
    );
    const again = await screen.findByRole("button", { name: "Try again" });
    expect(screen.getByText("Could not connect")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Fix" })).toBeNull();
    problem = "key_rejected";
    fireEvent.click(again);
    const fix = await screen.findByRole("button", { name: "Fix" });
    expect(getComputers).toHaveBeenCalledTimes(2);
    expect(computerAction).not.toHaveBeenCalled();
    expect(screen.getByText("Key was rejected")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    fireEvent.click(fix);
    expect(screen.getByLabelText("Instabox API key")).toBeTruthy();
  });

  it("web: Desktops and Instabox, no Folders; pair shows the code field", async () => {
    const client = fakeClient({ getComputers: async () => EMPTY });
    const { rerender } = render(
      <Providers client={client}>
        <ComputersPage onPair={noop} />
      </Providers>,
    );
    expect(await screen.findByText("No Desktop yet")).toBeTruthy();
    expect(screen.queryByText("Folders")).toBeNull();
    rerender(
      <Providers client={client}>
        <PairDesktop onDone={noop} />
      </Providers>,
    );
    expect(screen.getByLabelText("Pairing code")).toBeTruthy();
  });

  it("Desktop app: shows Folders for this Desktop and the Pair button", async () => {
    const platform = { ...createBrowserPlatform(), kind: "desktop" as const, bridge: bridge() };
    const client = fakeClient({ getComputers: async () => EMPTY });
    const { rerender } = render(
      <Providers client={client}>
        <PlatformProvider platform={platform}>
          <ComputersPage onPair={noop} />
        </PlatformProvider>
      </Providers>,
    );
    expect(await screen.findByText("Folders")).toBeTruthy();
    expect(await screen.findByText("No access")).toBeTruthy();
    rerender(
      <Providers client={client}>
        <PlatformProvider platform={platform}>
          <PairDesktop onDone={noop} />
        </PlatformProvider>
      </Providers>,
    );
    expect(screen.getByRole("button", { name: "Pair" })).toBeTruthy();
  });
});

it.each(["create", "attach"])("opens Name and color after %s", async (action) => {
  const onOpen = vi.fn();
  const computer = { ...EMPTY.computer, hasKey: true };
  const computerAction = vi.fn(async () => ({
    ...computer,
    status: "running",
    computer: { id: "cmp_cloud", name: "Build", color: "violet" },
  }));
  render(
    <Providers client={fakeClient({ computerAction, getComputers: async () => ({ ...EMPTY, computer }) })}>
      <ComputersPage onPair={noop} onOpen={onOpen} />
    </Providers>,
  );
  if (action === "attach")
    fireEvent.change(await screen.findByLabelText("Instabox name or ID"), { target: { value: "box" } });
  fireEvent.click(
    await screen.findByRole("button", { name: action === "attach" ? "Link Computer" : "Create Computer" }),
  );
  await waitFor(() => expect(onOpen).toHaveBeenCalledWith({ computer: "cmp_cloud", edit: "name" }));
});

it("opens Pairing from Add a desktop and keeps paired computers compact (#370)", async () => {
  const onPair = vi.fn();
  const onOpen = vi.fn();
  const onAddCloud = vi.fn();
  const desktop = {
    id: "dsk_primary",
    platform: "macos",
    name: "Studio",
    presence: "online",
    agents: [{ agent: "codex", installed: true, login: "signed_in" }],
    folders: [],
  };
  const computer = {
    ...EMPTY.computer,
    hasKey: true,
    status: "running",
    computer: { id: "cmp_1", name: "Build", color: "cyan" },
    folders: [],
  };
  const getComputers = async () => ({ desktops: [desktop], computer, cliReleased: true });
  render(
    <Providers client={fakeClient({ getComputers })}>
      <ComputersPage onPair={onPair} onOpen={onOpen} onAddCloud={onAddCloud} />
    </Providers>,
  );
  fireEvent.click(await screen.findByRole("button", { name: /Add a desktop/ }));
  expect(screen.getByText("For a server with no screen")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Set up" }));
  expect(screen.getByText("npx duckbot pair")).toBeTruthy();
  expect(screen.getByText("The code works for 10 minutes.")).toBeTruthy();
  expect(screen.getByLabelText("Pairing code")).toBeTruthy();
  expect(onPair).not.toHaveBeenCalled();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await waitFor(() => expect(screen.queryByLabelText("Pairing code")).toBeNull());
  expect(screen.getByText("Install Duck Bot Desktop or the command line.")).toBeTruthy();
  expect(screen.queryByText("Folder access")).toBeNull();
  expect(screen.queryByRole("button", { name: "Remove Studio" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Studio", description: "Online now, Codex" }));
  expect(onOpen).toHaveBeenCalledWith({ desktop: "dsk_primary" });
  fireEvent.click(screen.getByRole("button", { name: "Instabox · Build" }));
  expect(onOpen).toHaveBeenCalledWith({ computer: "cmp_1" });
  fireEvent.click(screen.getByRole("button", { name: "Add account" }));
  expect(onAddCloud).toHaveBeenCalledWith(true);
  expect(screen.getByRole("button", { name: "Pause all Runs" })).toBeTruthy();
});

it("updates each online installation once and skips offline Desktops", async () => {
  const agents = [{ agent: "codex", installed: true, login: "signed_in", version: "1.0.0", latestVersion: "1.1.0" }];
  const desktops = ["Studio", "Laptop", "Offline"].map((name, i) => ({
    id: "dsk_" + i,
    name,
    agents,
    platform: "linux",
    presence: i === 2 ? "offline" : "online",
    folders: [],
  }));
  const computerAction = vi.fn(async () => EMPTY.computer);
  render(
    <Providers client={fakeClient({ getComputers: async () => ({ ...EMPTY, desktops }), computerAction })}>
      <ComputersPage onPair={vi.fn()} onOpen={vi.fn()} />
    </Providers>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Update all" }));
  await waitFor(() => expect(computerAction).toHaveBeenCalledTimes(2));
  for (const id of ["dsk_0", "dsk_1"])
    expect(computerAction).toHaveBeenCalledWith({ action: "update-agent", agent: "codex", revision: 0, id });
});

it.each([false, undefined])("keeps Desktop Pairing without a published CLI (%s)", async (cliReleased) => {
  const onPair = vi.fn();
  const client = fakeClient({ getComputers: async () => ({ ...EMPTY, cliReleased }) });
  render(
    <Providers client={client}>
      <ComputersPage onPair={onPair} onOpen={noop} />
    </Providers>,
  );
  await screen.findByText(/desktop yet|Add a desktop/i);
  expect(screen.queryByText(/command line/i)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Pair a Desktop" }));
  expect(onPair).toHaveBeenCalledOnce();
  expect(screen.queryByText("npx duckbot pair")).toBeNull();
});

it("opens ordinary Pairing for a second Desktop before release", async () => {
  const onPair = vi.fn();
  const desktops = [
    { id: "dsk_primary", platform: "linux", name: "Studio", presence: "online", agents: [], folders: [] },
  ];
  const client = fakeClient({ getComputers: async () => ({ ...EMPTY, desktops, cliReleased: false }) });
  render(
    <Providers client={client}>
      <ComputersPage onPair={onPair} onOpen={noop} />
    </Providers>,
  );
  fireEvent.click(await screen.findByRole("button", { name: /Add a desktop/ }));
  expect(screen.queryByText(/command line|Set up/i)).toBeNull();
  expect(onPair).toHaveBeenCalledOnce();
});
