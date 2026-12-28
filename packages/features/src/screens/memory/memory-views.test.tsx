// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import { localDayKey, type ActivityLogEntry } from "@duckbot/domain";
import { onlineManager, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { BotPanelHost, botPanelParams } from "../bot";
import { useOverlayNavigation } from "../settings/navigation";
import { BOT, MemoryNavigation, NOW, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";
import { MemoryDrillView } from "./memory-views";

const MEMORY = "/chat/chief-of-staff?panel=memory";

beforeAll(stubDom);
const phone = (matches: boolean) =>
  vi.stubGlobal("matchMedia", () => ({ matches, addEventListener() {}, removeEventListener() {} }));
beforeEach(() => phone(false));
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
});

const memory = (id: string, content: string) => ({
  id,
  botId: BOT.id,
  content,
  source: "remember",
  shared: false,
  createdAt: NOW,
  updatedAt: NOW,
});
const change = (id: string, after: string, undoneAt: string | null = null) => ({
  id,
  botId: BOT.id,
  layer: "long-term",
  op: "add",
  targetId: `mem_${id}`,
  before: null,
  after,
  reason: "",
  source: "dreaming",
  createdAt: NOW,
  undoneAt,
  runId: null,
});
const PROPOSAL = {
  id: "prop_1",
  botId: BOT.id,
  key: "Work hours",
  proposedValue: "08:00–16:00",
  currentValue: "09:00–17:00",
  reason: "You started at 08:00.",
  status: "pending",
  createdAt: NOW,
  resolvedAt: null,
};
const down = () => Promise.reject(new ApiError(500, "internal", "Internal error"));

const queries: { current: QueryClient | null } = { current: null };

function Panel() {
  queries.current = useQueryClient();
  const nav = useOverlayNavigation();
  go.current = nav.setParams;
  return (
    <BotPanelHost
      renderMemory={(drill, bot, open) => (
        <MemoryDrillView drill={drill} bot={bot} open={open} onClose={() => nav.setParams(botPanelParams("memory"))} />
      )}
    />
  );
}

const go: { current: (update: Record<string, string | null>) => void } = { current: () => {} };

function mount(query: string, methods: Parameters<typeof fakeClient>[0]) {
  const href = { current: "" };
  const client = fakeClient({
    me: async () => ({ user: USER, bots: [BOT], hasModelKey: true }),
    listBots: async () => [BOT],
    getBotSettings: () => new Promise(() => {}),
    getProfile: async () => [],
    listProposals: async () => [],
    ...methods,
  });
  render(
    <Providers client={client}>
      <MemoryNavigation initial={`${MEMORY}${query}`} hrefRef={href}>
        <Panel />
      </MemoryNavigation>
    </Providers>,
  );
  return href;
}

const VIEWS = [
  ["profile", "getProfile", [], "No saved items"],
  ["profile", "listProposals", [], "No saved items"],
  ["long-term", "listLongTerm", [], "No saved items"],
  ["changes", "memoryChangelog", [], "No changes"],
  ["activity", "activityLog", { day: "2026-12-11", days: [], entries: [] }, "Nothing yet"],
] as const;

describe("a Memory list", () => {
  it.each(VIEWS)("%s: a failed %s is an error, and Try again loads it", async (view, method, data, empty) => {
    const load = vi.fn(down as () => Promise<unknown>);
    mount(`&view=${view}`, { [method]: load });
    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(screen.queryByText(empty)).toBeNull();
    load.mockResolvedValue(data);
    fireEvent.click(retry);
    expect(await screen.findByText(empty)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("says that it did not load when the device is offline", async () => {
    mount("", {});
    const open = await screen.findByRole("button", { name: /See and undo each change/ });
    onlineManager.setOnline(false);
    fireEvent.click(open);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByText("No changes")).toBeNull();
  });
});

it("does not call an old empty list empty when the next request fails", async () => {
  const listLongTerm = vi.fn(async () => [] as unknown[]);
  mount("&view=long-term", { listLongTerm });
  await screen.findByText("No saved items");
  listLongTerm.mockImplementation(down);
  await act(() => queries.current!.refetchQueries({ queryKey: ["bots", BOT.slug, "memory"] }));
  expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
  expect(screen.queryByText("No saved items")).toBeNull();
});

it("shows Try again when the Bot does not load", async () => {
  mount("&view=changes", { listBots: down });
  expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
});

describe("the Memory tab", () => {
  const summary = (profileCount: number, longTermCount: number, activityToday: number) => ({
    profileCount,
    longTermCount,
    activityToday,
    pendingProposals: 0,
    dreaming: { enabled: true, time: "04:30" },
    lastDreamAt: null,
  });

  it("shows the current counts, also after a change", async () => {
    const memorySummary = vi.fn(async () => summary(12, 1, 9));
    mount("", { memorySummary });
    expect(await screen.findByText("12 facts it always knows")).toBeTruthy();
    expect(screen.getByText("1 thing it learned")).toBeTruthy();
    expect(screen.getByText("9 things today")).toBeTruthy();
    memorySummary.mockResolvedValue(summary(12, 2, 10));
    await act(() => queries.current!.invalidateQueries({ queryKey: ["bots", BOT.slug, "memory"] }));
    expect(await screen.findByText("2 things it learned")).toBeTruthy();
    expect(screen.getByText("10 things today")).toBeTruthy();
  });

  it("shows no number when the counts do not load", async () => {
    mount("", { memorySummary: down });
    expect(await screen.findByText("Facts it always knows")).toBeTruthy();
    expect(screen.queryByText(/^0 /)).toBeNull();
  });

  it("saves Dreaming of this Bot with its time, and goes back after a failure", async () => {
    let dreaming = { enabled: true, time: "04:30" };
    const updateBotSettings = vi.fn(async (_bot: string, body: { dreaming: typeof dreaming }) => {
      dreaming = body.dreaming;
      return { dreaming };
    });
    mount("", { getBotSettings: async () => ({ dreaming }), updateBotSettings });
    const control = await screen.findByRole("switch", { name: "Dreaming" });
    expect(control.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(control);
    await waitFor(() =>
      expect(updateBotSettings).toHaveBeenCalledWith(BOT.slug, { dreaming: { enabled: false, time: "04:30" } }),
    );
    await waitFor(() => expect(control.getAttribute("aria-checked")).toBe("false"));

    updateBotSettings.mockImplementation(down);
    fireEvent.click(control);
    expect((await screen.findByRole("alert")).textContent).toBe("Could not save. Try again.");
    await waitFor(() => expect(control.getAttribute("aria-checked")).toBe("false"));
  });

  it("shows no Dreaming switch when the setting does not load", async () => {
    mount("", { getBotSettings: down });
    expect(await screen.findByText("Could not load the Dreaming setting")).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
  });
});

describe("the Activity log", () => {
  // The test User is in Asia/Jakarta (UTC+7).
  const today = localDayKey(new Date(), USER.timezone);
  const event = (id: string, more: Partial<ActivityLogEntry>): ActivityLogEntry => ({
    id,
    botId: BOT.id,
    day: today,
    kind: "message",
    summary: id,
    detail: "",
    waiting: false,
    createdAt: `${today}T02:12:00.000Z`,
    ...more,
  });
  const asked = event("Asked to send a reply", { kind: "approval", detail: "Needs your Approval", waiting: true });
  const old = event("Morning brief", {
    kind: "routine",
    detail: "Routine Run · sent to Desk",
    day: "2026-12-10",
    // 01:05 of the next day in Jakarta.
    createdAt: "2026-12-09T18:05:00.000Z",
  });
  const item = async (text: string) =>
    within((await screen.findByText(text)).closest<HTMLElement>('[role="listitem"]')!);

  it("shows the type, the title, the detail and the time of each event, and orange only while it waits", async () => {
    let entries = [asked, old];
    mount("&view=activity", { activityLog: async () => ({ day: today, days: [today], entries }) });
    const row = await item("Asked to send a reply");
    expect(row.getByLabelText("Approval")).toBeTruthy();
    expect(row.getByText("09:12")).toBeTruthy();
    expect(row.getByText("Needs your Approval").className).toContain("text-warning");
    const other = await item("Morning brief");
    expect(other.getByLabelText("Routine")).toBeTruthy();
    expect(other.getByText("01:05")).toBeTruthy();
    expect(other.getByText("Routine Run · sent to Desk").className).not.toContain("text-warning");

    entries = [{ ...asked, detail: "Approved", waiting: false }, old];
    await act(() => queries.current!.invalidateQueries({ queryKey: ["bots", BOT.slug, "memory", "activity"] }));
    expect((await (await item("Asked to send a reply")).findByText("Approved")).className).not.toContain(
      "text-warning",
    );
  });

  it("finds an answer from another Surface on a past day, without an event on the socket", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const activityLog = vi.fn(async () => ({ day: today, days: [today], entries: [asked] }));
      mount("&view=activity", { activityLog });
      fireEvent.change(await screen.findByRole("searchbox"), { target: { value: "reply" } });
      await waitFor(() => expect(activityLog).toHaveBeenLastCalledWith(BOT.slug, { q: "reply" }));
      await screen.findByText("Needs your Approval");
      activityLog.mockResolvedValue({
        day: today,
        days: [today],
        entries: [{ ...asked, detail: "You denied", waiting: false }],
      });
      await act(() => vi.advanceTimersByTimeAsync(16_000));
      expect((await screen.findByText("You denied")).className).not.toContain("text-warning");
      // Nothing waits, so the search does not load again.
      const calls = activityLog.mock.calls.length;
      await act(() => vi.advanceTimersByTimeAsync(40_000));
      expect(activityLog.mock.calls.length).toBe(calls);
    } finally {
      vi.useRealTimers();
    }
  });

  it("searches all days with the day of each hit, and a selected day ends the search", async () => {
    const activityLog = vi.fn(async (_bot: string, { q }: { day?: string; q?: string }) => ({
      day: today,
      days: [today, "2026-12-10"],
      entries: q === "brief" ? [old] : q ? [] : [asked],
    }));
    mount("&view=activity", { activityLog });
    await screen.findByText("Asked to send a reply");
    expect(activityLog).toHaveBeenLastCalledWith(BOT.slug, { day: today });
    const search = screen.getByRole<HTMLInputElement>("searchbox", { name: "Search past days" });
    fireEvent.change(search, { target: { value: "brief" } });
    expect(await screen.findByText("Thu 10 Dec 01:05")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Day" }).textContent).toContain("All days");
    fireEvent.change(search, { target: { value: "nothing" } });
    expect(await screen.findByText("No matches")).toBeTruthy();

    fireEvent.click(screen.getByRole("combobox", { name: "Day" }));
    const option = await screen.findByRole("option", { name: "Thu 10 Dec" });
    fireEvent.mouseMove(option);
    fireEvent.click(option);
    await waitFor(() => expect(activityLog).toHaveBeenLastCalledWith(BOT.slug, { day: "2026-12-10" }));
    expect(search.value).toBe("");
  });
});

describe("Forget and Remove", () => {
  it("asks first, keeps the row after a failure, and never offers Edit", async () => {
    let list = [memory("m1", "Prefers short replies")];
    const deleteLongTerm = vi.fn(down as () => Promise<unknown>);
    mount("&view=long-term", { listLongTerm: async () => list, deleteLongTerm });
    fireEvent.click(await screen.findByRole("button", { name: "Forget" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Forget this item?" });
    expect(deleteLongTerm).not.toHaveBeenCalled();
    const confirm = within(dialog).getByRole("button", { name: "Forget" });
    expect(confirm.dataset["variant"]).toBe("danger");
    fireEvent.click(confirm);
    expect((await within(dialog).findByRole("alert")).textContent).toBe("Could not forget this item. Try again.");
    // The page behind the dialog.
    expect(screen.getAllByText("Prefers short replies").length).toBeGreaterThan(1);
    expect(screen.queryByRole("button", { name: /edit/i, hidden: true })).toBeNull();

    deleteLongTerm.mockImplementation(async () => {
      list = [];
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Forget" }));
    expect(await screen.findByText("No saved items")).toBeTruthy();
  });

  it("asks before it removes a Profile fact, and shows a failure offline", async () => {
    const setProfileEntry = vi.fn(down);
    mount("&view=profile", {
      getProfile: async () => [{ key: "City", value: "Berlin", updatedAt: NOW }],
      setProfileEntry,
    });
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Remove City?" });
    expect(setProfileEntry).not.toHaveBeenCalled();
    onlineManager.setOnline(false);
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe("Could not remove this fact. Try again.");
    expect(setProfileEntry).toHaveBeenCalledWith(BOT.slug, { key: "City", value: null });
    expect(screen.getByText("Berlin")).toBeTruthy();
  });
});

it("keeps an undone change in the list, and shows why an Undo failed on its row", async () => {
  let list = [change("a", "Likes tea"), change("b", "Works from Jakarta")];
  const undoMemoryChange = vi.fn(async (_bot: string, id: string) => {
    if (id === "b") throw new ApiError(409, "conflict", "Undo the newer change first");
    list = [change("a", "Likes tea", NOW), list[1]!];
  });
  mount("&view=changes", { memoryChangelog: async () => list, undoMemoryChange });
  const row = async (text: string) =>
    within((await screen.findByText(text)).closest<HTMLElement>('[role="listitem"]')!);
  fireEvent.click((await row("Works from Jakarta")).getByRole("button", { name: "Undo" }));
  const alert = await (await row("Works from Jakarta")).findByRole("alert");
  expect(alert.textContent).toBe("Undo the newer change first");
  fireEvent.click((await row("Likes tea")).getByRole("button", { name: "Undo" }));
  expect(await (await row("Likes tea")).findByText("Undone")).toBeTruthy();
  expect((await row("Works from Jakarta")).getByRole("button", { name: "Undo" })).toBeTruthy();
});

it("keeps a Profile Proposal after a failed answer, with a message", async () => {
  mount("&view=profile", { listProposals: async () => [PROPOSAL], resolveProposal: down });
  fireEvent.click(await screen.findByRole("button", { name: "Deny" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Couldn't send your answer. Try again.");
  expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
});

it("keeps the export dialog open after a failure, with the Bot, the format and Retry", async () => {
  const exportMemory = vi.fn(down);
  const href = mount("&export=memory", { exportMemory });
  const dialog = await screen.findByRole("dialog", { name: "Export memory" });
  expect(dialog.textContent).toContain("Chief of Staff's profile");
  fireEvent.click(within(dialog).getByRole("radio", { name: /JSON/ }));
  onlineManager.setOnline(false);
  fireEvent.click(within(dialog).getByRole("button", { name: "Export" }));
  const retry = await within(dialog).findByRole("button", { name: "Retry" });
  expect(within(dialog).getByRole("alert").textContent).toBe("Could not save the file. Try again.");
  expect(within(dialog).getByRole("radio", { name: /JSON/ }).getAttribute("aria-checked")).toBe("true");
  expect(dialog.textContent).toContain("Chief of Staff's profile");
  fireEvent.click(retry);
  await waitFor(() => expect(exportMemory).toHaveBeenCalledTimes(2));
  expect(exportMemory).toHaveBeenLastCalledWith(BOT.slug, "json");
  expect(href.current).toContain("export=memory");
  // Escape closes only the dialog, not the panel below it.
  await within(dialog).findByRole("button", { name: "Retry" });
  fireEvent.keyDown(dialog, { key: "Escape" });
  await waitFor(() => expect(href.current).toBe(MEMORY));
  expect(screen.getByTestId("bot-panel")).toBeTruthy();
});

it("keeps the export format after Cancel", async () => {
  const href = mount("&export=memory", {});
  const dialog = await screen.findByRole("dialog", { name: "Export memory" });
  fireEvent.click(within(dialog).getByRole("radio", { name: /JSON/ }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(href.current).toBe(MEMORY));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Export memory" })).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Export Memory" }));
  const again = await screen.findByRole("dialog", { name: "Export memory" });
  expect(within(again).getByRole("radio", { name: /JSON/ }).getAttribute("aria-checked")).toBe("true");
});

describe("on a phone", () => {
  it("Escape closes only the question above a drawer", async () => {
    phone(true);
    const href = mount("&view=long-term", { listLongTerm: async () => [memory("m1", "Likes tea")] });
    fireEvent.click(await screen.findByRole("button", { name: "Forget" }));
    const question = await screen.findByRole("alertdialog", { name: "Forget this item?" });
    fireEvent.keyDown(question, { key: "Escape" });
    await waitFor(() => expect(question.dataset["state"] ?? "closed").toBe("closed"));
    expect(href.current).toBe(`${MEMORY}&view=long-term`);
  });

  it("a link opens the panel and its Memory page together, and Escape closes only the page", async () => {
    phone(true);
    const href = mount("", { memoryChangelog: async () => [] });
    await screen.findByRole("button", { name: /^Changes/ });
    // The list of Bots is in the cache from now on.
    act(() => go.current({ panel: null }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    act(() => go.current(botPanelParams("memory", { view: "changes" })));
    const page = await screen.findByRole("dialog", { name: "Memory changes" });
    await waitFor(() => expect(page.contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(page, { key: "Escape" });
    await waitFor(() => expect(href.current).toBe(MEMORY));
    expect(screen.getByTestId("bot-panel")).toBeTruthy();
  });

  it("a page that opens from the Memory drawer closes alone", async () => {
    phone(true);
    const href = mount("", { memoryChangelog: async () => [] });
    fireEvent.click(await screen.findByRole("button", { name: /^Changes/ }));
    const page = await screen.findByRole("dialog", { name: "Memory changes" });
    fireEvent.keyDown(page, { key: "Escape" });
    await waitFor(() => expect(href.current).toBe(MEMORY));
    expect(screen.getByTestId("bot-panel")).toBeTruthy();
  });

  it.each([
    ["view=profile", "About you"],
    ["view=long-term", "Long-term memory"],
    ["view=changes", "Memory changes"],
    ["view=activity", "Activity log"],
    ["export=memory", "Export memory"],
  ])("%s is a drawer without ×, and closing it returns to the Memory tab", async (query, title) => {
    phone(true);
    const href = mount(`&${query}`, {
      listLongTerm: async () => [],
      memoryChangelog: async () => [],
      activityLog: async () => ({ day: "2026-12-11", days: [], entries: [] }),
    });
    const drawer = await screen.findByRole("dialog", { name: title });
    expect(drawer.dataset["slot"]).toBe("drawer-content");
    expect(within(drawer).queryByRole("button", { name: "Close" })).toBeNull();
    // The drawer is ready for the keyboard.
    await waitFor(() => expect(drawer.contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(drawer, { key: "Escape" });
    await waitFor(() => expect(href.current).toBe(MEMORY));
    expect(screen.getByRole("tab", { name: "Memory", hidden: true }).getAttribute("aria-selected")).toBe("true");
  });
});
