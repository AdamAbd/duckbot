// @vitest-environment jsdom
import { PlatformProvider, createBrowserPlatform, type BridgeStatus, type DesktopBridge } from "@duckbot/data";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { Providers, fakeClient, stubDom } from "../test-utils";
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

describe("Settings > Computers page (G6, F2, F3)", () => {
  it("web: Desktops and Instabox, no Folders; pair shows the code field", async () => {
    const client = fakeClient({ getComputers: async () => EMPTY });
    const { rerender } = render(
      <Providers client={client}>
        <ComputersPage pair={false} onPair={noop} onPaired={noop} />
      </Providers>,
    );
    expect(await screen.findByText("No Desktop yet")).toBeTruthy();
    expect(screen.queryByText("Folders")).toBeNull();
    rerender(
      <Providers client={client}>
        <ComputersPage pair onPair={noop} onPaired={noop} />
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
          <ComputersPage pair={false} onPair={noop} onPaired={noop} />
        </PlatformProvider>
      </Providers>,
    );
    expect(await screen.findByText("Folders")).toBeTruthy();
    expect(await screen.findByText("No access")).toBeTruthy();
    rerender(
      <Providers client={client}>
        <PlatformProvider platform={platform}>
          <ComputersPage pair onPair={noop} onPaired={noop} />
        </PlatformProvider>
      </Providers>,
    );
    expect(screen.getByRole("button", { name: "Pair" })).toBeTruthy();
  });
});
