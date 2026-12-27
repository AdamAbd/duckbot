// @vitest-environment jsdom
import { onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { NavigationProvider } from "../../navigation";
import { BOT, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";
import { RoutinesScreen } from "./routines-screen";

vi.mock("../../app/app-page", () => ({
  AppPage: ({ children, topBar }: { children: ReactNode; topBar?: ReactNode }) => (
    <>
      <div data-testid="top-bar">{topBar}</div>
      {children}
    </>
  ),
}));

const CODE = { ...BOT, id: "bot_2", slug: "code-bot", name: "Code Bot", role: "bot" as const };
const item = (at: string, title: string, more: object = {}) => ({
  key: `${title}@${at}`,
  botId: BOT.id,
  kind: "routine",
  refId: `rtn_${title}`,
  title,
  at,
  state: "upcoming",
  cadence: "Every day",
  doneAt: null,
  watches: false,
  ...more,
});
const routine = (title: string, more: object = {}) => ({
  id: `rtn_${title}`,
  botId: BOT.id,
  title,
  schedule: "0 16 * * 5",
  cadence: "Every Friday",
  timezone: "UTC",
  status: "active",
  nextRunAt: null,
  ...more,
});
const trigger = (title: string, more: object = {}) => ({
  id: `trg_${title}`,
  botId: BOT.id,
  app: "gmail",
  event: "new_email",
  title,
  status: "active",
  ...more,
});
const NONE = { routines: [], triggers: [], agenda: [] };
// Tuesday 8 December 2026, 10:30.
const WEEK = {
  routines: [routine("Morning brief")],
  triggers: [],
  agenda: [
    item("2026-12-08T08:00:00.000Z", "Morning brief", { state: "done", doneAt: "2026-12-08T08:02:00.000Z" }),
    item("2026-12-08T14:00:00.000Z", "Repo watcher"),
    item("2026-12-08T18:00:00.000Z", "Evening note"),
    item("2026-12-09T08:00:00.000Z", "Morning brief"),
  ],
};

beforeAll(stubDom);
beforeEach(() => {
  vi.setSystemTime(new Date("2026-12-08T10:30:00Z"));
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  vi.useRealTimers();
});

function show(listRoutines: (query: { bot?: string; from?: string }) => Promise<unknown>, initial = {}) {
  const search = { current: initial as Record<string, string | undefined> };
  const client = fakeClient({
    me: async () => ({ user: { ...USER, timezone: "UTC" }, bots: [BOT, CODE] }),
    listBots: async () => [BOT, CODE],
    listRoutines,
  });
  function Page() {
    const [value, setValue] = useState(search.current);
    search.current = value;
    const navigate = (to: string | { search?: Record<string, string | undefined> }) =>
      typeof to === "string" ? undefined : setValue(to.search ?? {});
    return (
      <NavigationProvider value={{ pathname: "/routines", search: value, hash: "", navigate, back: vi.fn() } as never}>
        <RoutinesScreen />
      </NavigationProvider>
    );
  }
  render(
    <Providers client={client}>
      <Page />
    </Providers>,
  );
  return search;
}

const section = (name: string) => screen.findByRole("region", { name });
const card = (region: HTMLElement) => region.querySelectorAll('[data-slot="agenda-card"]');
const lines = (region: HTMLElement) => region.querySelectorAll('[data-slot="agenda-separator"]');
const topBar = () => within(screen.getByTestId("top-bar"));
const openFilter = () => fireEvent.keyDown(topBar().getByRole("button", { name: "Filter by Bot" }), { key: "Enter" });

describe("Agenda", () => {
  it("shows one card for each day, with a line between the rows", async () => {
    show(async () => WEEK);
    const today = await section("Today");
    expect(card(today)).toHaveLength(1);
    expect(within(today).getAllByText(/Morning brief|Repo watcher|Evening note/)).toHaveLength(3);
    // The now line takes the place of the line between the first two rows.
    expect(within(today).getByText("Now 10:30")).toBeTruthy();
    expect(lines(today)).toHaveLength(1);
    expect(card(await section("Tomorrow"))).toHaveLength(1);
  });

  it("has the title and the filter in the Top Bar", async () => {
    show(async () => WEEK);
    await section("Today");
    expect(topBar().getByRole("heading", { name: "Routines" })).toBeTruthy();
    expect(topBar().getByRole("button", { name: "Filter by Bot" })).toBeTruthy();
    expect(screen.getAllByText("Routines")).toHaveLength(1);
  });

  it("changes the week and the day", async () => {
    const search = show(async () => WEEK);
    await section("Today");
    fireEvent.click(screen.getByRole("button", { name: "Wed 9" }));
    expect(search.current).toMatchObject({ day: "2026-12-09" });
    expect(screen.queryByRole("region", { name: "Today" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    expect(search.current).toMatchObject({ week: "2026-12-14", day: undefined });
  });
});

describe("Paused", () => {
  it("lists paused Routines below the agenda, tells the User to ask in chat, and opens the details", async () => {
    const search = show(async () => ({
      ...WEEK,
      routines: [
        ...WEEK.routines,
        routine("Weekly report", { status: "paused" }),
        routine("Berlin report", { status: "paused", timezone: "Europe/Berlin" }),
      ],
    }));
    const paused = await section("Paused");
    expect(card(paused)).toHaveLength(1);
    expect(within(paused).getByText("Chief of Staff · Every Friday at 16:00")).toBeTruthy();
    expect(within(paused).getByText("Chief of Staff · Every Friday at 16:00 · Europe/Berlin")).toBeTruthy();
    expect(within(paused).getByText("To resume a Routine, ask its Bot in chat.")).toBeTruthy();
    expect(within(paused).queryByText("Morning brief")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Resume/ })).toBeNull();
    fireEvent.click(within(paused).getByRole("button", { name: /Weekly report/ }));
    expect(search.current).toMatchObject({ routine: "rtn_Weekly report", rbot: BOT.slug });
  });

  it("is hidden without a paused Routine", async () => {
    show(async () => WEEK);
    await section("Today");
    expect(screen.queryByText("Paused")).toBeNull();
    expect(screen.queryByText("Triggers")).toBeNull();
  });
});

describe("Triggers", () => {
  it("shows active and paused Triggers of all Bots in one card", async () => {
    show(async () => ({
      ...NONE,
      triggers: [
        trigger("New email from Dana Lee"),
        trigger("New pull request", { botId: CODE.id, app: "github", status: "paused" }),
      ],
    }));
    const triggers = await section("Triggers");
    expect(card(triggers)).toHaveLength(1);
    expect(lines(triggers)).toHaveLength(1);
    expect(within(triggers).getByText("Chief of Staff · Gmail")).toBeTruthy();
    expect(within(triggers).getByText("Code Bot · GitHub")).toBeTruthy();
    expect(within(triggers).getAllByText("Paused")).toHaveLength(1);
    expect(within(triggers).getByText("To change a Trigger, ask its Bot in chat.")).toBeTruthy();
    expect(within(triggers).queryByRole("button")).toBeNull();
  });
});

describe("Bot filter", () => {
  it("filters the page, stays in the URL, and closes from the pill", async () => {
    const load = vi.fn(async (query: { bot?: string }) => (query.bot ? NONE : WEEK));
    const search = show(load, { week: "2026-12-07", day: "2026-12-08" });
    await section("Today");
    openFilter();
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Code Bot" }));
    expect(search.current).toEqual({ week: "2026-12-07", day: "2026-12-08", bot: CODE.slug });
    // A Bot without Routines keeps the filter.
    expect(await screen.findByText("No routines for Code Bot")).toBeTruthy();
    expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ bot: CODE.slug }));
    expect(topBar().getByRole("button", { name: "Filter by Bot" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove filter: Code Bot" }));
    expect(await section("Today")).toBeTruthy();
    expect(search.current).toEqual({ week: "2026-12-07", day: "2026-12-08", bot: undefined });
    expect(screen.queryByRole("button", { name: /Remove filter/ })).toBeNull();
  });

  it("keeps the pill when the Bot of the URL does not exist", async () => {
    show(() => Promise.reject(new Error("Not found")), { bot: "gone" });
    expect(await screen.findByText("Could not load routines")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove filter: gone" })).toBeTruthy();
  });
});

describe("Page states", () => {
  it("tells the User to ask any Bot when there is no Routine and no Trigger", async () => {
    show(async () => NONE);
    expect(await screen.findByText("No routines yet")).toBeTruthy();
    expect(screen.getByText("Ask any Bot in chat to do something on a schedule.")).toBeTruthy();
  });

  it("shows a spinner while the first week loads, not the empty page", async () => {
    show(() => new Promise(() => {}));
    expect(await screen.findByRole("status", { name: "Loading" })).toBeTruthy();
    expect(screen.queryByText("No routines yet")).toBeNull();
  });

  it("keeps the week, the day and the filter after a failed load, and loads again", async () => {
    const filters = { week: "2026-12-14", day: "2026-12-15", bot: BOT.slug };
    const load = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValue(WEEK);
    const search = show(load, filters);
    expect(await screen.findByText("Your schedule is unavailable. Your Routines can still run.")).toBeTruthy();
    // The User can go back from a week that does not load.
    expect(screen.getByRole("button", { name: "Previous week" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tue 15" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await section("Tue")).toBeTruthy();
    expect(search.current).toEqual(filters);
    expect(load.mock.calls[1]).toEqual(load.mock.calls[0]);
  });

  it("keeps a selected day of the current week after a failed load", async () => {
    show(() => Promise.reject(new Error("network")), { day: "2026-12-10" });
    expect(await screen.findByText("Could not load routines")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Thu 10" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("says that the User is offline, and loads when the connection returns", async () => {
    const load = vi.fn(async (query: { from?: string }) => (query.from?.startsWith("2026-12-07") ? WEEK : NONE));
    show(load);
    await section("Today");
    act(() => onlineManager.setOnline(false));
    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    expect(await screen.findByText("You are offline. Your Routines can still run.")).toBeTruthy();
    expect(screen.queryByText("No routines yet")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Previous week" }));
    expect(await section("Today")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    act(() => onlineManager.setOnline(true));
    expect(await screen.findByText("No routines yet")).toBeTruthy();
  });

  it("keeps the last result below the error when a refresh fails", async () => {
    const load = vi.fn().mockResolvedValueOnce(WEEK).mockRejectedValue(new Error("network"));
    show(load);
    await section("Today");
    act(() => onlineManager.setOnline(false));
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(screen.getByText("Could not load routines")).toBeTruthy());
    expect(within(await section("Today")).getByText("Repo watcher")).toBeTruthy();
  });
});
