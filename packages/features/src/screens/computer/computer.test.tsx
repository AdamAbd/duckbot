// @vitest-environment jsdom
import {
  ApiError,
  DUCKBOT_EVENTS,
  PlatformProvider,
  createLiveStore,
  createBrowserPlatform,
  type BridgeStatus,
  type DesktopBridge,
  type PauseAllResponse,
} from "@duckbot/data";
import type { CodingOutputChunk, ComputersView, DesktopView } from "@duckbot/domain";
import { toast } from "@duckbot/ui";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { ComputerDetail } from "../settings/pages/computer-detail";
import { HeaderActionContext } from "../settings/header";
import { BOT, NOW, Providers, fakeClient, stubDom } from "../settings/test-utils";
import {
  BotComputer,
  CodingRunCard,
  ComputersSettings,
  DesktopFolders,
  PairDesktop,
  codingPlace,
  codingSteps,
  codingTraceState,
  lastDiff,
  outputTail,
  pauseResultMessage,
  type PauseResult,
} from "./index";
import { DesktopFolderQuestion } from "./folder-question";
import { presenceText } from "./computers-settings";

beforeAll(stubDom);
afterEach(cleanup);

const DESKTOP: DesktopView = {
  id: "dsk_0123456789abcdefghijklmnop",
  name: "MacBook Pro",
  platform: "macos",
  appVersion: "0.1.0",
  presence: "online",
  pairedAt: NOW,
  lastSeenAt: NOW,
  folders: [{ path: "/Users/sam/Code/duckbot", name: "duckbot" }],
  foldersUpdatedAt: NOW,
  agents: [
    { agent: "claude-code", installed: true, login: "signed_in", authMethods: ["local_login", "api_key"] },
    { agent: "agy", installed: true, login: "signed_out", authMethods: ["local_login"] },
  ],
  agentsCheckedAt: NOW,
  activeRuns: 0,
};

const NO_COMPUTER: ComputersView["computer"] = {
  hasKey: false,
  status: "none",
  computer: null,
  agents: [],
  checkedAt: null,
};

function view(desktops: DesktopView[], computer: ComputersView["computer"] = NO_COMPUTER): ComputersView {
  return { desktops, computer };
}

function fakeBridge(status: Partial<BridgeStatus> = {}): DesktopBridge & { emit: (s: BridgeStatus) => void } {
  let handler: ((s: BridgeStatus) => void) | null = null;
  const current: BridgeStatus = {
    paired: false,
    desktopId: null,
    deviceName: "MacBook Pro",
    connection: { state: "unpaired" },
    pairing: null,
    pairingError: null,
    folders: [],
    activeRuns: 0,
    apiOrigin: "http://localhost",
    protocol: 1,
    ...status,
  };
  return {
    status: vi.fn(async () => current),
    pairStart: vi.fn(async () => current),
    pairCancel: vi.fn(async () => current),
    unpair: vi.fn(async () => current),
    listFolders: vi.fn(async () => current.folders),
    addFolder: vi.fn(async () => null),
    removeFolder: vi.fn(async () => true),
    listSessions: vi.fn(async () => []),
    stopAll: vi.fn(async () => ({ status: "paused" as const, stoppedRuns: [], server: "ok" as const })),
    onStatus: vi.fn(async (h: (s: BridgeStatus) => void) => {
      handler = h;
      return () => undefined;
    }),
    onSession: vi.fn(async () => () => undefined),
    emit: (s) => handler?.(s),
  };
}

function Desktop({ bridge, children }: { bridge: DesktopBridge; children: ReactNode }) {
  return (
    <PlatformProvider platform={{ ...createBrowserPlatform(), kind: "desktop", bridge }}>{children}</PlatformProvider>
  );
}

describe("ComputersSettings (G6, F1)", () => {
  it("shows the empty state and Instabox Connect before any Desktop is paired", async () => {
    const onAddKey = vi.fn();
    render(
      <Providers client={fakeClient({ getComputers: async () => view([]) })}>
        <ComputersSettings onPair={() => undefined} onAddCloud={onAddKey} />
      </Providers>,
    );
    expect(await screen.findByText("No Desktop yet")).toBeTruthy();
    expect(screen.getByText(/Install the Duck Bot Desktop app on your computer and sign in/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pair a Desktop" })).toBeTruthy();
    expect(screen.getByText("No cloud computer yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Connect" }));
    expect(onAddKey).toHaveBeenCalled();
  });

  it("lists a Desktop with presence, agents and Missed Runs; Sign in checks again", async () => {
    const detect = vi.fn(async () => ({ agents: [] }));
    const onOpenDesk = vi.fn();
    render(
      <Providers client={fakeClient({ getComputers: async () => view([DESKTOP]), detectDesktopAgents: detect })}>
        <ComputersSettings onPair={() => undefined} missedRuns={2} onOpenDesk={onOpenDesk} />
      </Providers>,
    );
    expect(await screen.findByText("MacBook Pro")).toBeTruthy();
    expect(screen.getByText("Online now")).toBeTruthy();
    expect(screen.getByText("2 Missed Runs this week")).toBeTruthy();
    expect(screen.getByText("Your Desktop was offline")).toBeTruthy();
    expect(screen.getByText(/CLI signed in/)).toBeTruthy();
    expect(screen.getByText("Ready")).toBeTruthy();
    expect(screen.getByText("Not signed in")).toBeTruthy();
    expect(screen.getAllByText("Not installed")).toHaveLength(2); // Codex and OpenCode
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(detect).toHaveBeenCalledWith(DESKTOP.id));
    fireEvent.click(screen.getByRole("button", { name: "Open Desk" }));
    expect(onOpenDesk).toHaveBeenCalled();
  });

  it.each([
    ["macos", "macOS"],
    ["linux", "Linux"],
    ["windows", "Windows"],
  ] as const)("shows %s without unreleased access", async (platform, label) => {
    const desktop = { ...DESKTOP, platform, capabilities: { screenView: true } };
    render(
      <Providers client={fakeClient({ getComputers: async () => view([desktop]) })}>
        <ComputersSettings onPair={() => undefined} />
      </Providers>,
    );
    expect(await screen.findByText(label)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
  });

  it("removes a Desktop after confirmation", async () => {
    const revoke = vi.fn(async () => undefined);
    render(
      <Providers client={fakeClient({ getComputers: async () => view([DESKTOP]), revokeDesktop: revoke })}>
        <ComputersSettings onPair={() => undefined} />
      </Providers>,
    );
    const open = async () => fireEvent.click(await screen.findByRole("button", { name: "Remove MacBook Pro" }));
    await open();
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(revoke).not.toHaveBeenCalled();
    await open();
    const remove = await screen.findByRole("button", { name: "Remove" });
    act(() => {
      remove.click();
      remove.click();
    });
    await waitFor(() => expect(revoke).toHaveBeenCalledWith(DESKTOP.id));
    expect(revoke).toHaveBeenCalledOnce();
    expect(document.body.textContent).not.toMatch(/disconnect/i);
  });

  it("keeps the state, the access mode and Remove in view, and shows the last contact time", async () => {
    const seen = new Date(Date.now() - 60_000).toISOString();
    const off = { ...DESKTOP, presence: "offline" as const, lastSeenAt: seen };
    const closed = { ...off, id: "dsk_1123456789abcdefghijklmnop", name: "Mac mini", folders: [], lastSeenAt: null };
    render(
      <Providers client={fakeClient({ getComputers: async () => view([off, closed]) })}>
        <ComputersSettings onPair={() => undefined} />
      </Providers>,
    );
    expect(await screen.findByText(/^Offline since \d/)).toBeTruthy();
    expect(screen.getByText("Offline · Not connected yet")).toBeTruthy();
    expect(screen.getByText("Read and write")).toBeTruthy();
    expect(screen.getByText("No access")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove MacBook Pro" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove Mac mini" })).toBeTruthy();
  });

  it("shows the time in the User time zone and adds the date for earlier days", () => {
    const now = new Date("2026-12-27T10:00:00Z");
    expect(presenceText({ presence: "asleep", lastSeenAt: "2026-12-26T01:15:00Z" }, "Asia/Jakarta", now)).toBe(
      "Asleep since 26 Dec · 08:15",
    );
    const at = (lastSeenAt: string) => presenceText({ presence: "offline", lastSeenAt }, "Asia/Jakarta", now);
    expect(at("2026-12-27T01:15:00Z")).toBe("Offline since 08:15");
    expect(at("2026-12-26T01:15:00Z")).toBe("Offline since 26 Dec · 08:15");
    expect(at("2025-12-27T01:15:00Z")).toBe("Offline since 27 Dec 2025 · 08:15");
  });

  it("a full Instabox plan has one action: link a Computer that exists. Refresh offers Create again", async () => {
    const action = vi.fn(async () => {
      throw new ApiError(409, "conflict", "Computer limit reached.", { reason: "quota_reached" });
    });
    let refresh: (() => void) | undefined;
    render(
      <Providers
        client={fakeClient({
          getComputers: async () => view([], { ...NO_COMPUTER, hasKey: true }),
          computerAction: action,
        })}
      >
        <HeaderActionContext.Provider value={(a) => (refresh = a?.onAction)}>
          <ComputersSettings onPair={() => undefined} />
        </HeaderActionContext.Provider>
      </Providers>,
    );
    const create = await screen.findByRole("button", { name: "Create Computer" });
    act(() => {
      create.click();
      create.click();
    });
    expect(await screen.findByText(/Your Instabox plan is full/)).toBeTruthy();
    expect(action).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Create Computer" })).toBeNull();
    expect(screen.getByRole("button", { name: "Link Computer" })).toBeTruthy();
    act(() => refresh!());
    expect(await screen.findByRole("button", { name: "Create Computer" })).toBeTruthy();
  });

  it("a full plan on Wake says what to do, and Wake stays the one action", async () => {
    const action = vi.fn(async () => {
      throw new ApiError(409, "conflict", "Computer limit reached.", { reason: "quota_reached" });
    });
    const computer = { id: "cmp_1", name: "Test box", autoPauseMinutes: 30, createdAt: "2026-12-11T09:00:00.000Z" };
    const paused = { ...NO_COMPUTER, hasKey: true, status: "paused" as const, computer };
    render(
      <Providers client={fakeClient({ getComputers: async () => view([], paused), computerAction: action })}>
        <ComputersSettings onPair={() => undefined} />
      </Providers>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Wake" }));
    expect(await screen.findByText("Your Instabox plan is full. Pause another box.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Wake" })).toBeTruthy();
  });

  it("offline: says so, keeps the last known list, and Pause all Runs is still there", async () => {
    const getComputers = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch"));
    getComputers.mockResolvedValueOnce(view([DESKTOP])).mockRejectedValue(new TypeError("Failed to fetch"));
    let refresh: (() => void) | undefined;
    render(
      <Providers client={fakeClient({ getComputers })}>
        <HeaderActionContext.Provider value={(a) => (refresh = a?.onAction)}>
          <ComputersSettings onPair={() => undefined} />
        </HeaderActionContext.Provider>
      </Providers>,
    );
    expect(await screen.findByText("Could not load your computers")).toBeTruthy();
    expect(screen.getByText("Check your connection and try again.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pause all Runs" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("MacBook Pro")).toBeTruthy();
    act(() => refresh!());
    expect(await screen.findByText("Could not refresh")).toBeTruthy();
    expect(screen.getByText("MacBook Pro")).toBeTruthy();
  });

  it("Desktop app: Pair again after revoke, and Pause all Runs uses the Desktop command one time", async () => {
    const bridge = fakeBridge({ paired: false, connection: { state: "revoked" } });
    (bridge.listSessions as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        runId: "run_1",
        agent: "claude-code",
        mode: "interactive",
        auth: "api_key",
        branch: "b",
        worktree: "/w",
        startedAt: 0,
        state: "running",
        pid: 1,
      },
    ]);
    const onPair = vi.fn();
    render(
      <Providers client={fakeClient({ getComputers: async () => view([]) })}>
        <Desktop bridge={bridge}>
          <ComputersSettings onPair={onPair} />
        </Desktop>
      </Providers>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Pair again" }));
    expect(onPair).toHaveBeenCalled();
    expect(await screen.findByText("1 Run on this Desktop")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pause all Runs" }));
    expect(bridge.stopAll).not.toHaveBeenCalled();
    const confirm = within(await screen.findByRole("dialog")).getByRole("button", { name: "Pause all Runs" });
    act(() => {
      confirm.click();
      confirm.click();
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(bridge.stopAll).toHaveBeenCalledOnce();
  });
});

describe("Pause all Runs", () => {
  it("web: asks first, and names the computers that did not answer", async () => {
    const warning = vi.spyOn(toast, "warning").mockReturnValue(1);
    const pauseAll = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({ stopped: 2, computersNotAnswered: ["Mac mini"], botsNotAnswered: [] });
    render(
      <Providers client={fakeClient({ getComputers: async () => view([DESKTOP]), pauseAll })}>
        <ComputersSettings onPair={() => undefined} />
      </Providers>,
    );
    const open = async () => {
      fireEvent.click(await screen.findByRole("button", { name: "Pause all Runs" }));
      return within(await screen.findByRole("dialog"));
    };
    fireEvent.click((await open()).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(pauseAll).not.toHaveBeenCalled();

    const dialog = await open();
    fireEvent.click(dialog.getByRole("button", { name: "Pause all Runs" }));
    expect(await dialog.findByText("Duck Bot did not answer. Runs can still be active. Try again.")).toBeTruthy();
    expect(warning).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole("button", { name: "Pause all Runs" }));
    await waitFor(() =>
      expect(warning).toHaveBeenCalledWith(
        "Some Runs did not stop.",
        expect.objectContaining({ description: "Mac mini did not answer. Runs there can still be active." }),
      ),
    );
    expect(pauseAll).toHaveBeenCalledTimes(2);
    warning.mockRestore();
  });

  it("keeps the dialog when the list arrives, and shows the result also after the page closes", async () => {
    const warning = vi.spyOn(toast, "warning").mockReturnValue(1);
    let list!: (v: ComputersView) => void;
    let answer!: (v: PauseAllResponse) => void;
    const { unmount } = render(
      <Providers
        client={fakeClient({
          getComputers: () => new Promise<ComputersView>((r) => (list = r)),
          pauseAll: () => new Promise<PauseAllResponse>((r) => (answer = r)),
        })}
      >
        <ComputersSettings onPair={() => undefined} />
      </Providers>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Pause all Runs" }));
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: "Pause all Runs" }));
    await act(async () => list(view([DESKTOP])));
    expect(await screen.findByText("MacBook Pro")).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
    unmount();
    answer({ stopped: 0, computersNotAnswered: ["Mac mini"], botsNotAnswered: [] });
    await waitFor(() => expect(warning).toHaveBeenCalledOnce());
    warning.mockRestore();
  });

  it("never says that all Runs paused when a part did not answer", () => {
    const text = (r?: PauseResult) => {
      const { title, description } = pauseResultMessage(r);
      return [title, description].filter(Boolean).join(" ");
    };
    expect(text({ stopped: 2 })).toBe("All Runs paused. 2 Runs stopped.");
    expect(text({ stopped: 0 })).toBe("All Runs paused. No Runs were active.");
    expect(text({ server: "ok", stoppedRuns: ["a"] })).toBe("All Runs paused. 1 Run stopped on this Desktop.");
    expect(text({ server: "signed_out", stoppedRuns: ["a"] })).toBe(
      "1 Run stopped on this Desktop. Cloud Runs were not paused. Sign in to pause them.",
    );
    for (const server of ["unreachable", "failed", "not_available"] as const) {
      expect(text({ server, stoppedRuns: [] })).toBe(
        "No Runs on this Desktop. Cloud Runs were not paused. Duck Bot did not answer.",
      );
    }
    expect(text({ stopped: 1, computersNotAnswered: ["Mac mini", "Test box"], botsNotAnswered: ["Code Bot"] })).toBe(
      "Some Runs did not stop. Mac mini and Test box did not answer. Runs there can still be active. " +
        "Code Bot did not answer. Those Runs were not paused.",
    );
    expect(text()).toBe("All Runs paused.");
  });
});

describe("PairDesktop (F2)", () => {
  it("web: sends the normalized 8-character code and shows server errors", async () => {
    const confirm = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(400, "invalid_code", "bad"))
      .mockResolvedValueOnce({ desktop: DESKTOP });
    const onDone = vi.fn();
    render(
      <Providers client={fakeClient({ confirmDesktopPairing: confirm })}>
        <PairDesktop onDone={onDone} />
      </Providers>,
    );
    const input = screen.getByLabelText("Pairing code");
    expect(document.querySelectorAll('[data-slot="input-otp-slot"]')).toHaveLength(8);
    const pair = screen.getByRole("button", { name: "Pair" }) as HTMLButtonElement;
    fireEvent.change(input, { target: { value: "abc" } });
    expect(pair.disabled).toBe(true);
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.paste(input, { clipboardData: { getData: () => "7q2k-xm4p" } });
    fireEvent.click(pair);
    expect(await screen.findByText("That code does not match. Check the Desktop app and try again.")).toBeTruthy();
    expect(confirm).toHaveBeenLastCalledWith("7Q2KXM4P");
    fireEvent.click(pair);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(DESKTOP.id));
    expect(screen.getByText("Your Desktop opens only the folders you allow in the Desktop app.")).toBeTruthy();
  });

  it("uses one try for a double click and for a key that the User holds down", async () => {
    const confirm = vi.fn(async () => {
      throw new ApiError(400, "invalid_code", "bad");
    });
    render(
      <Providers client={fakeClient({ confirmDesktopPairing: confirm })}>
        <PairDesktop onDone={() => undefined} />
      </Providers>,
    );
    const input = screen.getByLabelText("Pairing code");
    fireEvent.change(input, { target: { value: "7q2kxm4p" } });
    const pair = screen.getByRole("button", { name: "Pair" });
    act(() => {
      pair.click();
      pair.click();
    });
    expect(await screen.findByText("That code does not match. Check the Desktop app and try again.")).toBeTruthy();
    expect(confirm).toHaveBeenCalledOnce();
    fireEvent.keyDown(input, { key: "Enter", repeat: true });
    await new Promise((r) => setTimeout(r, 20));
    expect(confirm).toHaveBeenCalledOnce();
  });

  it("shows the wait time at the limit, and an expired code asks for a new one", async () => {
    const confirm = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(410, "expired_code", "old"))
      .mockRejectedValueOnce(new ApiError(429, "rate_limited", "wait", { retryAfterSeconds: 400 }))
      .mockRejectedValueOnce(new ApiError(429, "rate_limited", "wait", { retryAfterSeconds: 1 }));
    const page = () => (
      <Providers client={fakeClient({ confirmDesktopPairing: confirm })}>
        <PairDesktop onDone={() => undefined} />
      </Providers>
    );
    const { unmount } = render(page());
    const click = () => {
      fireEvent.change(screen.getByLabelText("Pairing code"), { target: { value: "7q2kxm4p" } });
      fireEvent.click(screen.getByRole("button", { name: "Pair" }));
    };
    const disabled = () => (screen.getByRole("button", { name: "Pair" }) as HTMLButtonElement).disabled;
    click();
    expect(await screen.findByText("That code expired. Get a new one in the Desktop app.")).toBeTruthy();
    click();
    expect(
      await screen.findByText("Too many tries. Wait 7 minutes, then get a new code in the Desktop app."),
    ).toBeTruthy();
    expect(disabled()).toBe(true);
    unmount();
    render(page());
    click();
    expect(await screen.findByText(/Wait 1 minute,/)).toBeTruthy();
    await waitFor(() => expect(disabled()).toBe(false), { timeout: 3000 });
  });

  it("checks an online device against the signed-in account before allowing a new Pairing", async () => {
    const bridge = fakeBridge({ paired: true, desktopId: DESKTOP.id, connection: { state: "online" } });
    const onDone = vi.fn();
    const unpair = vi.spyOn(bridge, "unpair");
    const pairStart = vi.spyOn(bridge, "pairStart");
    render(
      <Providers client={fakeClient({ listDesktops: async () => ({ desktops: [] }) })}>
        <Desktop bridge={bridge}>
          <PairDesktop onDone={onDone} />
        </Desktop>
      </Providers>,
    );
    fireEvent.click(await screen.findByText("Remove saved Pairing"));
    expect(unpair).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Cancel"));
    expect(unpair).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Remove saved Pairing"));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(unpair).toHaveBeenCalledOnce());
    expect(pairStart).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("finishes only after the server lists the local Desktop", async () => {
    const bridge = fakeBridge();
    const onDone = vi.fn();
    render(
      <Providers client={fakeClient({ listDesktops: async () => ({ desktops: [DESKTOP] }) })}>
        <Desktop bridge={bridge}>
          <PairDesktop onDone={onDone} />
        </Desktop>
      </Providers>,
    );
    fireEvent.click(screen.getByText("Pair"));
    const status = await bridge.status();
    act(() => bridge.emit({ ...status, paired: true, desktopId: DESKTOP.id, connection: { state: "online" } }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(DESKTOP.id));
  });

  it("Desktop app: Pair calls pairStart and shows the code and pairing errors", async () => {
    const bridge = fakeBridge();
    render(
      <Providers client={fakeClient({})}>
        <Desktop bridge={bridge}>
          <PairDesktop onDone={() => undefined} />
        </Desktop>
      </Providers>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Pair" }));
    await waitFor(() => expect(bridge.pairStart).toHaveBeenCalled());
    bridge.emit({
      ...(await bridge.status()),
      connection: { state: "pairing" },
      pairing: { code: "ABCD2345", expiresAt: 0 },
    });
    expect(await screen.findByText("ABCD-2345")).toBeTruthy();
    bridge.emit({ ...(await bridge.status()), pairingError: "The code expired." });
    expect(await screen.findByText("The code expired.")).toBeTruthy();
  });

  it("Desktop app: Use a code asks the daemon for a Pairing code", async () => {
    const bridge = fakeBridge();
    render(
      <Providers client={fakeClient({})}>
        <Desktop bridge={bridge}>
          <PairDesktop onDone={() => undefined} />
        </Desktop>
      </Providers>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Use a code" }));
    await waitFor(() => expect(bridge.pairStart).toHaveBeenCalledWith("code"));
  });
});

describe("DesktopFolders (F3)", () => {
  it("shows the resolved local path and answers only with the Desktop and request IDs", async () => {
    const question = {
      id: crypto.randomUUID(),
      surface: "mobile" as const,
      createdAt: Date.now(),
      path: "/Users/test/Work/site",
    };
    const bridge = fakeBridge({ paired: true, desktopId: DESKTOP.id, folderRequest: question });
    const answer = vi.fn(async () => {});
    bridge.answerFolder = answer;
    const client = fakeClient({
      me: async () => ({ user: { id: "user_1" } }),
      getComputers: async () =>
        view([{ ...DESKTOP, folderRequest: { ...question, path: "~/Work/site", expired: false, failed: false } }]),
    });
    render(
      <Providers client={client}>
        <Desktop bridge={bridge}>
          <DesktopFolderQuestion />
        </Desktop>
      </Providers>,
    );
    const dialog = within(await screen.findByRole("dialog", { name: "Allow this folder?" }));
    expect(dialog.getByText(question.path)).toBeTruthy();
    expect(dialog.getByText("Asked from your phone, just now.")).toBeTruthy();
    expect(answer).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole("button", { name: "Allow" }));
    expect(answer).toHaveBeenCalledExactlyOnceWith(DESKTOP.id, question.id, true);
  });
  it("refreshes Runs when the Bridge refuses removal after a Run starts", async () => {
    const bridge = fakeBridge({
      paired: true,
      desktopId: DESKTOP.id,
      folders: [{ id: "f1", path: "/home/projects/site", name: "Site", addedAt: 0 }],
    });
    const remove = vi.spyOn(bridge, "removeFolder").mockRejectedValue("folder in use");
    const run = {
      id: "run_1",
      executor: "desktop",
      desktopId: DESKTOP.id,
      status: "starting",
      folder: "/home/projects/site",
    };
    const client = fakeClient({
      getComputers: async () => view([DESKTOP]),
      listBots: async () => [BOT],
      getBotSettings: async () => ({ execution: "desktop", desktopId: DESKTOP.id }),
      listCodingRuns: async () => ({ runs: remove.mock.calls.length ? [run] : [] }),
    });
    render(
      <Providers client={client}>
        <Desktop bridge={bridge}>
          <ComputerDetail params={{ desktop: DESKTOP.id }} open={vi.fn()} onSignedOut={vi.fn()} />
        </Desktop>
      </Providers>,
    );
    const menu = await screen.findByLabelText("Access to Site");
    fireEvent.mouseDown(menu);
    fireEvent.click(menu);
    const option = await screen.findByRole("option", { name: "No access" });
    fireEvent.pointerMove(option);
    fireEvent.mouseMove(option);
    fireEvent.click(option);
    await waitFor(() => expect(remove).toHaveBeenCalledWith("f1"));
    expect(await screen.findByText("In use by Chief of Staff")).toBeTruthy();
    expect(screen.queryByLabelText("Access to Site")).toBeNull();
  });

  it("hides folder removal while the Bot uses the folder", async () => {
    const bridge = fakeBridge({
      paired: true,
      folders: [{ id: "f1", path: "/home/projects/site", name: "Site", addedAt: 0 }],
    });
    render(
      <Providers client={fakeClient({})}>
        <Desktop bridge={bridge}>
          <DesktopFolders inUse={() => [{ ...BOT, character: "chief-of-staff" }]} />
        </Desktop>
      </Providers>,
    );
    expect(await screen.findByText("In use by Chief of Staff")).toBeTruthy();
    expect(screen.queryByLabelText("Access to Site")).toBeNull();
  });

  it("renders nothing on web", () => {
    const { container } = render(
      <Providers client={fakeClient({})}>
        <DesktopFolders />
      </Providers>,
    );
    expect(container.innerHTML).toBe("");
  });

  it("Desktop app: No access when empty; Add folder opens the native picker", async () => {
    const bridge = fakeBridge({ paired: true, connection: { state: "online" } });
    render(
      <Providers client={fakeClient({})}>
        <Desktop bridge={bridge}>
          <DesktopFolders />
        </Desktop>
      </Providers>,
    );
    expect(await screen.findByText("No access")).toBeTruthy();
    expect(
      screen.getByText("Only here, in the Desktop app. Choose what your Bots can open on MacBook Pro."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add folder" }));
    await waitFor(() => expect(bridge.addFolder).toHaveBeenCalled());
  });

  it("Desktop app: lists allowed folders as Read and write", async () => {
    const bridge = fakeBridge({
      paired: true,
      folders: [{ id: "f1", path: "/Users/sam/Code/duckbot", name: "duckbot", addedAt: 0 }],
    });
    render(
      <Providers client={fakeClient({})}>
        <Desktop bridge={bridge}>
          <DesktopFolders />
        </Desktop>
      </Providers>,
    );
    expect(await screen.findByText("~/Code/duckbot")).toBeTruthy();
    expect(screen.getByText("Read and write")).toBeTruthy();
  });
});

describe("BotComputer (J8)", () => {
  it("selects an allowed Computer folder for this Bot", async () => {
    const update = vi.fn(async () => ({}));
    const box = {
      ...NO_COMPUTER,
      hasKey: true,
      status: "running" as const,
      computer: { id: "cmp_1", name: "Cloud", autoPauseMinutes: 30, createdAt: NOW },
      folders: [
        { id: "a", path: "work" },
        { id: "b", path: "projects/shop" },
      ],
    };
    render(
      <Providers
        client={fakeClient({
          getComputers: async () => view([], box),
          getBotSettings: async () => ({ execution: "computer" }),
          updateBotSettings: update,
        })}
      >
        <BotComputer bot="chief-of-staff" botName="Chief of Staff" />
      </Providers>,
    );
    fireEvent.click(await screen.findByText("projects/shop"));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith("chief-of-staff", {
        computerFolder: { account: "PRIMARY", folderId: "b", folder: "projects/shop" },
      }),
    );
  });
  it("selects a folder for the Coding Agent without changing Runs on", async () => {
    const settings = { execution: "desktop", desktopId: DESKTOP.id, brain: {} };
    const update = vi.fn(async () => ({ ...settings, sandboxFolderIds: { SECOND: "b" } }));
    const box = {
      ...NO_COMPUTER,
      hasKey: true,
      account: "SECOND",
      status: "running" as const,
      computer: { id: "cmp_2", name: "Studio", autoPauseMinutes: 30, createdAt: NOW },
      folders: [
        { id: "a", path: "work" },
        { id: "b", path: "projects/shop" },
      ],
    };
    render(
      <Providers
        client={fakeClient({
          getComputers: async () => view([DESKTOP], box),
          getBotSettings: async () => settings,
          getModelSlots: async () => ({
            main: null,
            backup: null,
            background: null,
            agent: "codex",
            agentComputer: "cmp_2",
          }),
          updateBotSettings: update,
        })}
      >
        <BotComputer bot="chief-of-staff" botName="Chief of Staff" />
      </Providers>,
    );
    expect(await screen.findByText("Folders on Studio")).toBeTruthy();
    expect(screen.getByText("~/Code/duckbot")).toBeTruthy();
    fireEvent.click(screen.getByText("projects/shop"));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith("chief-of-staff", {
        computerFolder: { account: "SECOND", folderId: "b", folder: "projects/shop" },
      }),
    );
    expect(await screen.findByRole("radio", { name: "projects/shop", checked: true })).toBeTruthy();
  });

  it("shows Runs on and the folders from the Desktop allowlist", async () => {
    const update = vi.fn(async () => ({}));
    render(
      <Providers
        client={fakeClient({
          getComputers: async () => view([{ ...DESKTOP, capabilities: { terminal: true } }]),
          getBotSettings: async () => ({ execution: "desktop", workingFolder: "/Users/sam/Code/duckbot" }) as never,
          updateBotSettings: update,
        })}
      >
        <BotComputer bot="chief-of-staff" botName="Chief of Staff" onConnectComputer={() => undefined} />
      </Providers>,
    );
    expect(await screen.findByText("Where Chief of Staff runs commands and Skills.")).toBeTruthy();
    expect(screen.getByText("Runs on")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
    expect(screen.getByText("Online")).toBeTruthy();
    expect(screen.getByText("~/Code/duckbot")).toBeTruthy();
    expect(screen.getByText("Starts here")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Connect" })).toBeTruthy();
  });
});

describe("Coding Agent Run card helpers (F4, F5, F7)", () => {
  const chunk = (seq: number, type: CodingOutputChunk["type"], text: string): CodingOutputChunk => ({
    runId: "run_1",
    seq,
    type,
    text,
    tool: null,
    at: NOW,
  });

  it("maps Run status to Worked Trace states and steps", () => {
    expect(codingTraceState({ status: "running" })).toBe("working");
    expect(codingTraceState({ status: "waiting" })).toBe("working");
    expect(codingTraceState({ status: "succeeded" })).toBe("done");
    expect(codingTraceState({ status: "cancelled" })).toBe("stopped");
    expect(codingTraceState({ status: "timed_out" })).toBe("failed");
    const out = [chunk(1, "text", "hi"), chunk(2, "tool_call", "Re-running tests")];
    expect(codingSteps({ status: "running" }, out)).toEqual([
      { id: "run_1:2", label: "Re-running tests", status: "running" },
    ]);
    expect(codingSteps({ status: "waiting" }, out).at(-1)).toMatchObject({ label: "Waiting for your approval" });
    expect(codingSteps({ status: "cancelled" }, out).at(-1)).toMatchObject({ status: "stopped" });
  });

  it("shows one failed start and hides transport retries", () => {
    expect(codingSteps({ status: "failed" }, [])).toEqual([{ id: "start", label: "Start the agent", status: "error" }]);
    expect(
      outputTail([
        chunk(1, "stderr", "codex_api::responses_websocket"),
        chunk(2, "text", "401 Unauthorized: Missing bearer"),
      ]),
    ).toEqual([]);
  });

  it("keeps the newest output lines for the card (D3)", () => {
    const out = [
      chunk(1, "status", "Started"),
      chunk(2, "text", "Reading the project"),
      ...Array.from({ length: 8 }, (_, i) => chunk(3 + i, "text", `Working ${i}…`)),
      chunk(11, "stderr", "warn: slow disk\n"),
      chunk(12, "tool_call", "Write"),
    ];
    expect(outputTail(out)).toEqual([
      "Working 3…",
      "Working 4…",
      "Working 5…",
      "Working 6…",
      "Working 7…",
      "warn: slow disk",
    ]);
    expect(outputTail([chunk(1, "status", "Started")])).toEqual([]);
  });

  it.each(["web", "mobile"] as const)(
    "the %s chat card shows stored output, then live output lines (D3)",
    async (kind) => {
      const run = {
        id: "run_1",
        botId: "bot_1",
        kind: "coding-agent",
        agent: "claude-code",
        executor: "desktop",
        desktopId: DESKTOP.id,
        computerId: null,
        authSource: "api_key",
        mode: "interactive",
        turnRunId: "run_turn",
        threadId: "main",
        routineId: null,
        title: "Write notes",
        projectDir: "/tmp/app",
        worktree: null,
        branch: null,
        commit: null,
        pullRequestUrl: null,
        summary: null,
        status: "running",
        exitCode: null,
        errorCode: null,
        budgetSeconds: 1800,
        startedAt: NOW,
        endedAt: null,
      };
      let recovered = false;
      const client = fakeClient({
        getCodingRun: async () => ({
          run: recovered ? { ...run, status: "succeeded", exitCode: 0, endedAt: NOW } : run,
          output: [
            chunk(1, "status", "Started"),
            chunk(2, "text", "Reading the project"),
            ...(recovered
              ? [chunk(3, "text", "Working 1…"), chunk(4, "text", "Missed"), chunk(5, "text", "Next")]
              : []),
          ],
        }),
      });
      const store = createLiveStore();
      render(
        <Providers client={client}>
          <PlatformProvider platform={{ ...createBrowserPlatform(), kind }}>
            <CodingRunCard bot="chief-of-staff" runId="run_1" store={store} />
          </PlatformProvider>
        </Providers>,
      );
      const toggle = await screen.findByRole("button", { name: /Started/ });
      expect(screen.queryByText("Reading the project")).toBeNull();
      fireEvent.click(toggle);
      expect(await screen.findByText("Reading the project")).toBeTruthy();
      act(() => {
        store.dispatch(DUCKBOT_EVENTS.codingOutput, {
          runId: "run_1",
          threadId: "main",
          seq: 3,
          type: "text",
          text: "Working 1…",
          tool: null,
          at: NOW,
        });
      });
      expect(await screen.findByText("Working 1…")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "See output" }));
      const dialog = await screen.findByRole("dialog", { name: "Output" });
      expect(dialog.textContent).toContain("Reading the project");
      expect(dialog.textContent).toContain("Working 1…");
      act(() => {
        for (const seq of [3, 5, 5]) {
          store.dispatch(DUCKBOT_EVENTS.codingOutput, {
            ...chunk(seq, "text", seq === 3 ? "Working 1…" : "Next"),
            threadId: "main",
          });
        }
      });
      expect(within(dialog).getAllByText("Working 1…")).toHaveLength(1);
      expect(within(dialog).queryByText("Row 4 unavailable")).toBeNull();
      expect(within(dialog).getAllByText("Next")).toHaveLength(1);
      // The socket missed the fourth row and final status. Reopen against the recovered snapshot.
      fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
      recovered = true;
      act(() => {
        store.dispatch(DUCKBOT_EVENTS.codingRun, { run });
      });
      fireEvent.click(screen.getByRole("button", { name: "See output" }));
      const reopened = within(await screen.findByRole("dialog", { name: "Output" }));
      expect(await reopened.findByText("Succeeded · Exit 0")).toBeTruthy();
      expect(reopened.getByText("Missed")).toBeTruthy();
      expect(reopened.queryByText("Row 4 unavailable")).toBeNull();
      expect(reopened.getAllByText("Next")).toHaveLength(1);
    },
  );

  it("names the computer and folder of a Run, and says when the computer is not known", () => {
    expect(codingPlace({ computerName: "MacBook Pro", folder: "/Users/sam/Code/duckbot" })).toBe(
      "MacBook Pro · ~/Code/duckbot",
    );
    expect(codingPlace({ computerName: "Cloud box", folder: "@bot" })).toBe("Cloud box · Private folder");
    expect(codingPlace({ computerName: null, folder: null })).toBe("Computer not known");
  });

  it("reads the changed files of Codex", () => {
    const changes = [
      { path: "a.ts", kind: "add" },
      { path: "b.ts", kind: "delete" },
      { path: "c.ts", kind: "update" },
    ];
    const lines = [
      { kind: "added", text: "+ a.ts" },
      { kind: "removed", text: "- b.ts" },
      { kind: "context", text: "  c.ts" },
    ];
    expect(lastDiff([chunk(1, "diff", JSON.stringify(changes))])).toEqual({ lines });
    expect(lastDiff([chunk(1, "diff", JSON.stringify({ type: "file_change", changes }))])).toEqual({ lines });
  });

  it("reads the last diff", () => {
    const d = lastDiff([
      chunk(
        1,
        "diff",
        "--- a/src/auth/session.ts\n+++ b/src/auth/session.ts\n@@ -1 +1 @@\n-const ttl = 60 * 60\n+const ttl = 60 * 60 * 1000\n return createSession(user, ttl)",
      ),
    ]);
    expect(d?.file).toBe("src/auth/session.ts");
    expect(d?.lines.map((l) => l.kind)).toEqual(["removed", "added", "context"]);
  });
});

it.each([
  { screenView: true, read: "allow", open: true },
  { screenView: false, read: "allow", open: false },
  { screenView: true, read: "deny", open: false },
])("gates Open in the Bot Panel on screen view $screenView and read $read", async ({ screenView, read, open }) => {
  const box = {
    ...NO_COMPUTER,
    hasKey: true,
    status: "running" as const,
    computer: { id: "cmp_1", name: "Studio", autoPauseMinutes: 30, createdAt: NOW },
    capabilities: { screenView, screenInput: true, runOutput: true, terminal: true },
  };
  render(
    <Providers
      client={fakeClient({
        getComputers: async () => view([], box),
        getBotSettings: async () => ({ execution: "computer", policy: { levels: { read } } }),
      })}
    >
      <BotComputer bot="chief-of-staff" botName="Chief of Staff" />
    </Providers>,
  );
  expect(await screen.findByText("Instabox · Studio")).toBeTruthy();
  expect(Boolean(screen.queryByRole("button", { name: "Open" }))).toBe(open);
});
