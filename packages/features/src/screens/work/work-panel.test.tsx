// @vitest-environment jsdom
import { ApiClientProvider, PlatformProvider, createBrowserPlatform, type ApiClient } from "@duckbot/data";
import { presetPolicy, type ActiveWork, type ActivityLogEntry } from "@duckbot/domain";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useMemo, useState } from "react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../app/config";
import { NavigationProvider, parseSearch, resolveHref, type Navigation } from "../../navigation";
import { RegistryOutlet } from "../../routes";
import { BOT, NOW, USER, fakeClient, fakeStorage, stubDom } from "../settings/test-utils";

const GROUP = { id: "grp_1", name: "Launch team", members: [], archived: false, createdAt: NOW };

beforeAll(() => {
  stubDom();
  const rect = { x: 0, y: 0, top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Range.prototype.getClientRects = () =>
    ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as never;
  document.elementFromPoint = () => null;
  vi.stubGlobal(
    "WebSocket",
    class {
      close() {}
    },
  );
});
beforeEach(() => {
  // 04:30 on 29 December in Jakarta, the zone of the User.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T21:30:00.000Z") });
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  vi.useRealTimers();
});

const TODAY = "2026-12-29";
const work = (more: Partial<ActiveWork> = {}): ActiveWork => ({
  runId: "run_1",
  origin: "user",
  status: "working",
  title: "Checking Gmail",
  computerName: null,
  startedAt: "2026-12-28T21:29:12.000Z",
  ...more,
});
const entry = (id: string, more: Partial<ActivityLogEntry>): ActivityLogEntry => ({
  id,
  botId: BOT.id,
  day: TODAY,
  kind: "message",
  summary: id,
  detail: "",
  waiting: false,
  createdAt: "2026-12-28T21:00:00.000Z",
  ...more,
});

function open(href: string, methods: Partial<Record<keyof ApiClient, (...args: never[]) => unknown>> = {}) {
  const client = fakeClient({
    me: async () => ({ user: USER, bots: [BOT] }),
    listBots: async () => [BOT],
    listGroups: async () => [GROUP],
    listChannels: async () => [],
    listConversations: async () => [],
    listDesk: async () => ({ needsYou: [], doneWhileAway: [] }),
    groupState: async () => ({
      group: { ...GROUP, leadBotId: null, responderMode: "lead", roundLimit: 6 },
      messages: [],
      round: { count: 0, limit: 6 },
      roundLimitReached: false,
      working: [],
    }),
    listMessages: async () => [],
    listTurns: async () => [],
    listApprovals: async () => [],
    listCodingRuns: async () => ({ runs: [] }),
    getOnboarding: async () => ({ step: "done" }),
    getBotSettings: async () => ({
      execution: "computer",
      sandboxAccount: "PRIMARY",
      brain: {},
      mode: "simple",
      policy: presetPolicy("ask-for-changes"),
    }),
    getComputers: async () => ({
      desktops: [],
      computer: { hasKey: true, status: "running", computer: { id: "c", name: "Cloud box" }, agents: [] },
    }),
    activeWork: async () => [],
    activityLog: async () => ({ day: TODAY, entries: [], days: [] }),
    chatSocketUrl: () => "ws://test",
    ...methods,
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const platform = createBrowserPlatform();
  const config = { storage: fakeStorage(new Map()) };
  const nav = { current: null as unknown as Navigation };
  function App() {
    const [at, setAt] = useState(href);
    nav.current = useMemo(() => {
      const url = new URL(at, "http://test");
      const state = { pathname: url.pathname, search: parseSearch(url.search), hash: url.hash.slice(1) };
      return { ...state, navigate: (to) => setAt(resolveHref(state, to)), back: () => {} };
    }, [at]);
    return (
      <QueryClientProvider client={qc}>
        <ApiClientProvider client={client}>
          <PlatformProvider platform={platform}>
            <NavigationProvider value={nav.current}>
              <FeaturesRoot config={config}>
                <RegistryOutlet />
              </FeaturesRoot>
            </NavigationProvider>
          </PlatformProvider>
        </ApiClientProvider>
      </QueryClientProvider>
    );
  }
  render(<App />);
  return { search: () => nav.current.search };
}
it("names the computer of the Coding Agent for chat, and the one of the Bot for other work (#208)", async () => {
  const work = (origin: string) => ({
    runId: "r1",
    origin,
    title: "Working",
    status: "working",
    startedAt: new Date().toISOString(),
    computerName: null,
  });
  const show = (origin: string, presence = "online") =>
    open(`${CHAT}?panel=work`, {
      getModelSlots: async () => ({
        main: null,
        background: null,
        backup: null,
        agent: "codex",
        agentComputer: "dsk_1",
      }),
      getComputers: async () => ({
        desktops: [
          { id: "dsk_1", name: "Test Mac", presence, agents: [{ agent: "codex", installed: true }], folders: [] },
        ],
        computer: { hasKey: true, status: "running", computer: { id: "c", name: "Cloud box" }, agents: [] },
      }),
      activeWork: async () => [work(origin)],
    });
  show("user");
  expect(await screen.findByText(/Test Mac/)).toBeTruthy();
  cleanup();
  show("routine");
  expect(await screen.findByText(/Cloud box/)).toBeTruthy();
  cleanup();
  // A BYOK Model answers.
  show("user", "offline");
  expect(await screen.findByText(/Cloud box/)).toBeTruthy();
});

const CHAT = "/chat/chief-of-staff";
const panel = () => screen.findByTestId("work-panel");

it("Work opens and closes one panel, the Bot name opens the other, and the Composer stays", async () => {
  const app = open(CHAT);
  const button = await screen.findByRole("button", { name: "Work" });
  const composer = document.querySelector('[contenteditable="true"]');
  expect(composer).toBeTruthy();
  button.focus();
  fireEvent.click(button);
  const work = within(await panel());
  expect(await work.findByText("Not working right now")).toBeTruthy();
  expect(work.getByTestId("current-work").querySelector("img")?.getAttribute("width")).toBe("56");
  expect(await work.findByText("Cloud box")).toBeTruthy();
  expect(await work.findByText("Nothing yet")).toBeTruthy();
  expect(work.queryByRole("button", { name: /Stop|Take control|Open computer/ })).toBeNull();
  expect(work.queryByRole("img", { name: /screen/i })).toBeNull();
  // The same element: the draft and its files are in it.
  expect(document.querySelector('[contenteditable="true"]')).toBe(composer);

  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByTestId("work-panel")).toBeNull());
  expect(document.activeElement).toBe(button);
  expect(document.querySelector('[contenteditable="true"]')).toBe(composer);

  fireEvent.click(button);
  await panel();
  fireEvent.click(document.querySelector('[data-slot="bot-identity"]')!);
  expect(await screen.findByTestId("bot-panel")).toBeTruthy();
  expect(screen.queryByTestId("work-panel")).toBeNull();
  expect(app.search()["panel"]).toBe("profile");
});

it("a Group shows no Work", async () => {
  open("/groups/grp_1");
  await screen.findByRole("button", { name: "Group options" });
  expect(screen.queryByRole("button", { name: "Work" })).toBeNull();
});

it("says `Stopped` only after the server confirms and the work is gone", async () => {
  let active = [work({ computerName: "MacBook Pro" })];
  let confirm: (answer: { stopped: boolean }) => void = () => {};
  const stopRun = vi.fn(() => new Promise((resolve) => (confirm = resolve)));
  open(`${CHAT}?panel=work`, { activeWork: async () => active, stopRun });
  const view = within(await panel());
  expect(await view.findByText("Checking Gmail")).toBeTruthy();
  expect(view.getByText("Working for 48s")).toBeTruthy();
  expect(view.getByText("MacBook Pro")).toBeTruthy();

  const stop = view.getByRole("button", { name: "Stop" });
  fireEvent.click(stop);
  fireEvent.click(stop);
  await waitFor(() => expect(stopRun).toHaveBeenCalledExactlyOnceWith("chief-of-staff", "run_1"));
  await act(async () => confirm({ stopped: true }));
  // The server has the request, but the work still runs.
  expect(await view.findAllByText("Stopping…")).not.toHaveLength(0);
  expect(view.queryByText("Stopped")).toBeNull();
  active = [];
  expect(await view.findByText("Stopped", {}, { timeout: 3000 })).toBeTruthy();
  expect(view.queryByRole("button", { name: /Stop/ })).toBeNull();
});

it("a failed stop keeps the work and the button", async () => {
  const stopRun = vi.fn(async () => {
    throw new Error("offline");
  });
  open(`${CHAT}?panel=work`, { activeWork: async () => [work()], stopRun });
  fireEvent.click(await within(await panel()).findByRole("button", { name: "Stop" }));
  await waitFor(() => expect(stopRun).toHaveBeenCalledOnce());
  await waitFor(() => expect(screen.getByRole("button", { name: "Stop" }).getAttribute("aria-busy")).not.toBe("true"));
  expect(screen.getByText("Checking Gmail")).toBeTruthy();
  expect(screen.queryByText("Stopped")).toBeNull();
});

it("stops each piece of work on its own, and shows work that waits in orange", async () => {
  const stopRun = vi.fn(async () => ({ stopped: true }));
  open(`${CHAT}?panel=work`, {
    activeWork: async () => [
      work({ status: "waiting" }),
      work({ runId: "run_2", origin: "routine", title: "Reading the invoices", computerName: "Cloud box" }),
    ],
    stopRun,
  });
  const view = within(await panel());
  expect((await view.findByText("Needs your Approval")).className).toContain("text-warning");
  expect(view.getByText("Working for 48s · Cloud box")).toBeTruthy();
  fireEvent.click(view.getAllByRole("button", { name: "Stop" })[1]!);
  await waitFor(() => expect(stopRun).toHaveBeenCalledExactlyOnceWith("chief-of-staff", "run_2"));
});

it("shows today in the zone of the User, and loads one earlier day at a time", async () => {
  const days: Record<string, ActivityLogEntry[]> = {
    [TODAY]: [
      entry("Asked to send a reply", { kind: "approval", detail: "Needs your Approval", waiting: true }),
      entry("Worked with Codex", { detail: "Done", createdAt: "2026-12-28T18:05:00.000Z" }),
    ],
    "2026-12-27": [entry("Heartbeat", { day: "2026-12-27" })],
  };
  const activityLog = vi.fn(async (_bot: string, { day }: { day: string }) => ({
    day,
    entries: days[day] ?? [],
    days: [TODAY, "2026-12-27"],
  }));
  open(`${CHAT}?panel=work`, { activityLog });
  const view = within(await panel());
  expect((await view.findByText("Needs your Approval")).className).toContain("text-warning");
  expect(view.getByText("Worked with Codex").className).toContain("font-semibold");
  expect(view.getByText("Done").className).not.toContain("text-warning");
  expect(view.getByText("01:05")).toBeTruthy();
  expect(new Set(activityLog.mock.calls.map(([, q]) => q.day))).toEqual(new Set([TODAY]));

  fireEvent.click(view.getByRole("button", { name: "Earlier days" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Sun 27 Dec" }));
  expect(await view.findByText("Heartbeat")).toBeTruthy();
  expect(view.getByText("Activity on Sun 27 Dec")).toBeTruthy();
  expect(view.queryByText("Worked with Codex")).toBeNull();
});

it("a failed load is an error, never the idle state", async () => {
  let fails = true;
  const answer = <T,>(value: T) =>
    vi.fn(async () => {
      if (fails) throw new Error("500");
      return value;
    });
  open(`${CHAT}?panel=work`, {
    activeWork: answer([]),
    activityLog: answer({ day: TODAY, entries: [], days: [] }),
  });
  const view = within(await panel());
  expect(await view.findByText("Could not load the work")).toBeTruthy();
  expect(await view.findByText("Could not load the activity")).toBeTruthy();
  expect(view.queryByText("Not working right now")).toBeNull();
  expect(view.queryByText("Nothing yet")).toBeNull();
  fails = false;
  for (const retry of view.getAllByRole("button", { name: "Try again" })) fireEvent.click(retry);
  expect(await view.findByText("Not working right now")).toBeTruthy();
  expect(await view.findByText("Nothing yet")).toBeTruthy();
});

it("keeps the work and its Stop when a later request fails", async () => {
  let fails = false;
  const activeWork = vi.fn(async () => {
    if (fails) throw new Error("500");
    return [work()];
  });
  const stopRun = vi.fn(async () => {
    fails = true;
    return { stopped: true };
  });
  open(`${CHAT}?panel=work`, { activeWork, stopRun });
  const view = within(await panel());
  fireEvent.click(await view.findByRole("button", { name: "Stop" }));
  expect(await view.findByText("Could not load the work", {}, { timeout: 3000 })).toBeTruthy();
  expect(view.getByText("Checking Gmail")).toBeTruthy();
  expect(view.queryByText("Stopped")).toBeNull();
});

it("offline, it does not say that the Bot is idle", async () => {
  open(CHAT);
  fireEvent.click(await screen.findByRole("button", { name: "Work" }));
  await screen.findByText("Not working right now");
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  act(() => onlineManager.setOnline(false));
  fireEvent.click(screen.getByRole("button", { name: "Work" }));
  expect(await screen.findByText("You're offline")).toBeTruthy();
  expect(screen.queryByText("Not working right now")).toBeNull();
});

it("the settings button opens the computer settings of the Bot, with Back", async () => {
  const app = open(`${CHAT}?panel=work`);
  fireEvent.click(await within(await panel()).findByRole("button", { name: "Computer settings" }));
  expect(await screen.findByText("Where Chief of Staff runs commands and Skills.")).toBeTruthy();
  expect(app.search()).toEqual({ panel: "work", view: "computer" });
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(await screen.findByText("Not working right now")).toBeTruthy();
});
