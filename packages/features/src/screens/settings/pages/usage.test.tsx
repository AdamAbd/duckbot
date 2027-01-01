// @vitest-environment jsdom
import { NavigationProvider } from "../../../navigation";
import { UsageSlot } from "../../../app/app-page";
import { createApiClient, type ApiClient } from "@duckbot/data";
import { toast } from "@duckbot/ui";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { SettingsHost } from "../settings-host";
import { BOT, MemoryNavigation, Providers, Signed, USER, fakeClient, stubDom } from "../test-utils";

beforeAll(stubDom);
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Monday, 17:00 in Jakarta. */
const NOW = Date.parse("2026-12-28T10:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

const DESKTOP = { id: "dsk_1", name: "MacBook Pro" };
interface Check {
  agent?: string;
  desktopId?: string;
  /** Percent used, as the vendor sends it, and the reset time. */
  five?: [number, number | null];
  week?: [number, number | null];
  at?: number;
}
const check = ({ agent = "claude-code", desktopId = DESKTOP.id, five, week, at = NOW }: Check) => ({
  desktopId,
  agent,
  fiveHourPercent: five?.[0] ?? null,
  fiveHourResetsAt: five?.[1] ? iso(five[1]) : null,
  sevenDayPercent: week?.[0] ?? null,
  sevenDayResetsAt: week?.[1] ? iso(week[1]) : null,
  checkedAt: iso(at),
});
const view = (checks: Check[], desktops = [DESKTOP]) => ({
  bots: {
    days: ["2026-12-28"],
    rows: [{ botId: BOT.id, vendor: "openai", day: "2026-12-28", inputTokens: 5, outputTokens: 5, runs: 9 }],
    runs: [{ botId: BOT.id, day: "2026-12-28", runs: 3 }],
  },
  codingAgents: {
    source: "desktop-statusline",
    status: checks.length > 0 ? "ok" : "unavailable",
    snapshots: checks.map(check),
    desktops,
  },
});
const PREFS = { fiveHourWarning: 20, weeklyWarning: null, usageWarning: true, needsYou: true, doneWhileAway: false };

function clock(at = NOW) {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: at });
}
/** The page after some time, without a reload. */
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function show(
  getUsage: () => unknown,
  { timezone = USER.timezone, client }: { timezone?: string; client?: ApiClient } = {},
) {
  const href = { current: "" };
  const calls: string[] = [];
  const methods: Record<string, () => unknown> = {
    me: async () => ({ user: { ...USER, timezone }, bots: [BOT], hasModelKey: true }),
    listBots: async () => [BOT],
    listAccounts: async () => [],
    listApps: async () => ({ configured: true, catalog: [], connections: [] }),
    listMcpServers: async () => [],
    listVendors: async () => [],
    getNotificationSettings: async () => PREFS,
    getUsage: async () => getUsage(),
  };
  const spied = Object.fromEntries(Object.entries(methods).map(([name, fn]) => [name, () => (calls.push(name), fn())]));
  render(
    <Providers client={client ?? fakeClient(spied)}>
      <Signed>
        <MemoryNavigation initial="/?settings=usage" hrefRef={href}>
          <SettingsHost />
        </MemoryNavigation>
      </Signed>
    </Providers>,
  );
  return { href, calls };
}
const page = () => screen.getByRole("dialog").textContent ?? "";
const meter = (name: string) => screen.getByLabelText(name).getAttribute("aria-valuetext");
/** The line that tells the User what to do. */
const help = () => screen.queryByText(/^No newer numbers/)?.textContent;
const refresh = () => fireEvent.click(screen.getByRole("button", { name: "Refresh" }));

it("shows what is left of each limit, when it resets, and the time of the check", async () => {
  clock();
  show(() =>
    view([
      { agent: "codex", five: [9, NOW + 4 * HOUR], week: [33, NOW + 3 * DAY], at: NOW - HOUR },
      // Four of seven days are left, and 34 percent: at this pace it ends 1.5 days from now.
      { five: [33, NOW + 3 * HOUR], week: [66, NOW + 4 * DAY] },
    ]),
  );
  expect((await screen.findByRole("tab", { name: "Limits" })).getAttribute("aria-selected")).toBe("true");
  await screen.findByText("Claude Code");
  expect(meter("Claude Code 5-hour limit")).toBe("67% left");
  expect(meter("Claude Code weekly limit")).toBe("34% left");
  expect(meter("Codex 5-hour limit")).toBe("91% left");
  // 17:00 + 3 hours in Jakarta. The day after tomorrow at 06:05 is Wednesday.
  for (const text of ["Resets 20:00", "Resets Friday", "May run out Wednesday", "MacBook Pro · Checked 17:00"])
    expect(screen.getByText(text)).toBeTruthy();
  expect(screen.getByText("MacBook Pro · Checked 16:00")).toBeTruthy();
  expect(screen.getAllByText(/May run out/)).toHaveLength(1);
  expect(page()).not.toMatch(/% used|\$|No newer/);
});

it("shows a reached limit in red with its reset time, and hides a limit that the vendor does not send", async () => {
  clock();
  show(() => view([{ five: [100, NOW + 2 * HOUR] }]));
  const zero = await screen.findByText("0%");
  expect(zero.className).toContain("text-destructive");
  expect(screen.getByText("Resets 19:00")).toBeTruthy();
  expect(screen.queryByText("Weekly")).toBeNull();
  expect(page()).not.toContain("May run out");
});

it("removes the old percent at the reset time on the open page, with one timer", async () => {
  clock();
  const { calls } = show(() => view([{ five: [40, NOW + 2 * HOUR], week: [10, NOW + 3 * DAY] }]));
  await screen.findByText("60%");
  const reads = calls.filter((c) => c === "getUsage").length;
  await pass(2 * HOUR - MINUTE);
  expect(screen.getByText("60%")).toBeTruthy();
  await pass(MINUTE + 1000);
  expect(screen.queryByText("60%")).toBeNull();
  expect(screen.queryByLabelText("Claude Code 5-hour limit")).toBeNull();
  expect(screen.getByText("Reset")).toBeTruthy();
  expect(screen.getByText("Waiting for next check")).toBeTruthy();
  expect(screen.getByText("No newer numbers. Chat with Claude Code on MacBook Pro.")).toBeTruthy();
  // The other limit keeps its number, and the page asked for nothing.
  expect(meter("Claude Code weekly limit")).toBe("90% left");
  expect(calls.filter((c) => c === "getUsage")).toHaveLength(reads);
});

it("uses the day in the Time zone of the User, and changes it at midnight", async () => {
  clock(Date.parse("2026-12-28T16:30:00Z")); // 23:30 on Monday in Jakarta
  const now = Date.now();
  show(() => view([{ week: [10, now + DAY], at: now }]));
  await screen.findByText("Resets Tuesday");
  expect(screen.getByText("MacBook Pro · Checked 23:30")).toBeTruthy();
  await pass(31 * MINUTE);
  expect(screen.getByText("Resets 23:30")).toBeTruthy();
  expect(screen.getByText("MacBook Pro · Checked Monday, 23:30")).toBeTruthy();
});

it.each([
  // Clocks go back at 06:00 UTC: 01:00 to 01:59 occurs two times.
  ["autumn", "2026-11-01T04:30:00Z", "Checked 00:30", "Resets 03:30"],
  // Clocks go forward at 07:00 UTC: 02:00 does not exist.
  ["spring", "2026-03-08T05:30:00Z", "Checked 00:30", "Resets 05:30"],
])("keeps the length of a 5-hour limit over a daylight-saving change in %s", async (_, at, checked, resets) => {
  const now = Date.parse(at);
  clock(now);
  // One hour passed and 25 percent is used: it ends three hours later, before its reset.
  show(() => view([{ five: [25, now + 4 * HOUR], at: now }]), { timezone: "America/New_York" });
  await screen.findByText(resets);
  expect(screen.getByText(`MacBook Pro · ${checked}`)).toBeTruthy();
  const end = new Date(now + 3 * HOUR).toLocaleTimeString("en-GB", {
    timeZone: "America/New_York",
    hour: "2-digit",
    minute: "2-digit",
  });
  expect(screen.getByText(`May run out ${end}`)).toBeTruthy();
});

it("gives no pace warning for a limit that just started", async () => {
  clock();
  show(() => view([{ five: [3, NOW + 5 * HOUR - MINUTE] }]));
  await screen.findByText("97%");
  expect(page()).not.toContain("May run out");
});

it("shows an old value without a reset time, and a Desktop without a name", async () => {
  clock();
  show(() => view([{ five: [20, null] }], []));
  await screen.findByText("80%");
  expect(screen.getByText("Reset time not available")).toBeTruthy();
  expect(screen.getByText("Checked 17:00")).toBeTruthy();
  await pass(5 * HOUR + 1000);
  expect(screen.queryByText("80%")).toBeNull();
  expect(screen.getByText("No newer numbers. Chat with Claude Code on your Desktop.")).toBeTruthy();
});

it("sends one request to Duck Bot for Refresh, and tells the User what to do when nothing is newer", async () => {
  clock();
  let checks: Check[] = [{ five: [40, NOW + 2 * HOUR] }, { agent: "codex", week: [10, NOW + 3 * DAY] }];
  const requests: string[] = [];
  const answers: Record<string, unknown> = {
    "/api/me": { user: USER, bots: [BOT], hasModelKey: true },
    "/api/bots": [BOT],
    "/api/notifications": PREFS,
  };
  const client = createApiClient({
    baseUrl: "https://duckbot.test",
    auth: { kind: "cookie" },
    fetch: async (input) => {
      const url = String(input);
      requests.push(url);
      const path = new URL(url).pathname;
      const body = path === "/api/usage" ? view(checks) : answers[path];
      return body
        ? Response.json(body)
        : Response.json({ error: { code: "not_found", message: "No" } }, { status: 404 });
    },
  });
  show(() => null, { client });
  await screen.findByText("60%");
  expect(help()).toBeUndefined();
  await pass(100);

  requests.length = 0;
  refresh();
  await waitFor(() => expect(help()).toBe("No newer numbers. Chat with Claude Code or Codex on MacBook Pro."));
  expect(screen.getByText("60%")).toBeTruthy();
  expect(requests).toEqual(["https://duckbot.test/api/usage?days=7&vendors=2"]);

  // The button ignores a click until its loading state ends.
  await pass(1000);
  checks = [{ five: [45, NOW + 2 * HOUR], at: NOW + 1000 }, checks[1]!];
  refresh();
  await screen.findByText("55%");
  expect(help()).toBeUndefined();
  expect(requests).toHaveLength(2);
});

it("keeps the last check when Refresh fails", async () => {
  clock();
  const error = vi.spyOn(toast, "error");
  let fails = false;
  show(() => {
    if (fails) throw new Error("No connection");
    return view([{ five: [40, NOW + 2 * HOUR] }]);
  });
  await screen.findByText("60%");
  fails = true;
  refresh();
  await waitFor(() => expect(error).toHaveBeenCalledWith("No connection"));
  expect(screen.getByText("60%")).toBeTruthy();
  expect(help()).toBeUndefined();
});

it("offers Pair Desktop without limits, and what to do with a paired Desktop", async () => {
  const { href } = show(() => view([], []));
  await screen.findByText("No limits yet");
  expect(screen.getByText("Pair a Desktop to see what your coding agents have left.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Pair Desktop" }));
  expect(href.current).toContain("settings=computers&pair=desktop");
  cleanup();
  // A check without a limit is the same as no check.
  show(() => view([{}]));
  await screen.findByText("Chat with Claude Code or Codex on MacBook Pro to see what they have left.");
  expect(screen.getByRole("button", { name: "Pair Desktop" })).toBeTruthy();
});

it("shows Loading, then an error with Try again", async () => {
  let fails = true;
  show(() => {
    if (fails) throw new Error("No connection");
    return view([{ five: [40, null], at: Date.now() }]);
  });
  await screen.findByLabelText("Loading");
  await screen.findByText("No connection");
  fails = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByText("60%");
});

const DAYS = Array.from({ length: 30 }, (_, i) => iso(Date.parse("2026-11-29T12:00:00Z") + i * DAY).slice(0, 10));
const openBots = async () => {
  const tab = await screen.findByRole("tab", { name: "Bots" });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
};
const bars = () => screen.getAllByRole("img", { name: /: \d+ runs?$/ }).map((bar) => bar.getAttribute("aria-label"));
const list = (name: string) =>
  within(within(screen.getByRole("tabpanel")).getByRole("group", { name })).getAllByRole("listitem");
const texts = (name: string) => list(name).map((row) => row.textContent);
async function choose(value: string, label = "Period") {
  const menu = screen.getByRole("combobox", { name: label });
  fireEvent.mouseDown(menu);
  fireEvent.click(menu);
  const option = await screen.findByRole("option", { name: value });
  fireEvent.pointerMove(option);
  fireEvent.mouseMove(option);
  fireEvent.click(option);
}

/** Runs and tokens of a period, as the server sends them. */
const botsView = (days: string[], today = "2026-12-28") => {
  const token = { inputTokens: 1_000_000, outputTokens: 200_000, runs: 40 };
  return {
    ...view([{ five: [40, NOW + 2 * HOUR] }]),
    bots: {
      days,
      rows: [
        { botId: BOT.id, day: today, vendor: "openai", inputTokens: 100_000, outputTokens: 40_000, runs: 1 },
        ...(days.length > 1 ? [{ botId: "bot_gone", day: today, vendor: "anthropic", ...token }] : []),
        { botId: BOT.id, day: today, vendor: "codex", inputTokens: 0, outputTokens: 0, runs: 1 },
      ],
      runs: [
        { botId: BOT.id, day: today, runs: 2 },
        ...(days.length > 1 ? [{ botId: "bot_gone", day: "2026-12-24", runs: 8 }] : []),
        ...(days.length > 7 ? [{ botId: BOT.id, day: "2026-11-30", runs: 20 }] : []),
      ],
    },
  };
};

it("shows the Runs of each day and Bot and the tokens of each Model vendor, for the period of the menu", async () => {
  clock();
  const asked: number[] = [];
  const client = fakeClient({
    me: async () => ({ user: USER, bots: [BOT], hasModelKey: true }),
    listBots: async () => [BOT],
    getNotificationSettings: async () => PREFS,
    getUsage: async (days: number) => (asked.push(days), botsView(DAYS.slice(-days))),
  });
  const { href } = show(() => null, { client });
  await screen.findByText("60%");
  expect(screen.queryByRole("combobox", { name: "Period" })).toBeNull();
  await openBots();
  expect(href.current).toContain("show=bots");

  // 7 days. A Bot that is not in the list any more keeps its Runs, and Codex has no tokens of a key.
  await screen.findByText("10 runs");
  expect(screen.getByRole("combobox", { name: "Period" }).textContent).toBe("7 days");
  expect(page()).toContain("10 runs in the last 7 days");
  expect(bars()).toEqual([
    "Tue 22 Dec: 0 runs",
    "Wed 23 Dec: 0 runs",
    "Thu 24 Dec: 8 runs",
    "Fri 25 Dec: 0 runs",
    "Sat 26 Dec: 0 runs",
    "Sun 27 Dec: 0 runs",
    "Mon 28 Dec: 2 runs",
  ]);
  expect(texts("Bots")).toEqual(["Deleted Bot8 runs", `${BOT.name}2 runs`]);
  expect(texts("Models")).toEqual(["Anthropic1.2M tokens", "OpenAI140K tokens"]);
  expect(screen.queryByText("60%")).toBeNull();
  expect(page()).not.toMatch(/\$|Codex/);

  await choose("30 days");
  await screen.findByText("30 runs");
  expect(bars()).toHaveLength(30);
  expect(texts("Bots")).toEqual([`${BOT.name}22 runs`, "Deleted Bot8 runs"]);
  const chart = within(screen.getByRole("list", { name: "Runs for each day" }));
  for (const text of ["30 Nov", "7 Dec", "21 Dec", "Today"]) expect(chart.getByText(text)).toBeTruthy();

  await choose("Today");
  await waitFor(() => expect(bars()).toEqual(["Mon 28 Dec: 2 runs"]));
  expect(page()).toContain("2 runs today");
  expect(texts("Models")).toEqual(["OpenAI140K tokens"]);
  expect([...new Set(asked)]).toEqual([7, 30, 1]);
});

it("does not change the limits when a Bot has more Runs", async () => {
  clock();
  let runs = 0;
  show(() => ({
    ...view([{ five: [40, NOW + 2 * HOUR] }]),
    bots: { days: ["2026-12-28"], rows: [], runs: [{ botId: BOT.id, day: "2026-12-28", runs }] },
  }));
  await screen.findByText("60%");
  const before = screen.getByRole("tabpanel").textContent;
  runs = 5;
  refresh();
  await screen.findByText(/^No newer numbers/);
  expect(screen.getByRole("tabpanel").textContent).toBe(`${help()}${before}`);
  await openBots();
  await screen.findByText("5 runs", { selector: "p span" });
});

it("shows No runs yet, and keeps the period menu", async () => {
  clock();
  show(() => ({ ...view([]), bots: { days: DAYS.slice(-7), rows: [], runs: [] } }));
  await openBots();
  await screen.findByText("No runs yet");
  expect(screen.getByText("Runs from the last 7 days show here.")).toBeTruthy();
  expect(screen.queryByRole("list", { name: "Runs for each day" })).toBeNull();
  await choose("Today");
  await screen.findByText("Runs from today show here.");
});

it("reads the new days at midnight in the Time zone of the User", async () => {
  clock(Date.parse("2026-12-28T16:59:00Z")); // 23:59 on Monday in Jakarta
  let days = DAYS.slice(-7);
  const { calls } = show(() => botsView(days));
  await openBots();
  await screen.findByRole("img", { name: "Mon 28 Dec: 2 runs" });
  const reads = calls.filter((c) => c === "getUsage").length;
  days = [...days.slice(1), "2026-12-29"];
  await pass(61_000);
  await screen.findByRole("img", { name: "Tue 29 Dec: 0 runs" });
  expect(calls.filter((c) => c === "getUsage")).toHaveLength(reads + 1);
});

it("saves one warning level for each limit, and shows the saved level after a failed save", async () => {
  let fail = false;
  let saved: object = PREFS;
  const updateNotificationSettings = vi.fn(async (patch: object) => {
    if (fail) throw new Error("No connection");
    return (saved = { ...saved, ...patch });
  });
  const client = fakeClient({
    me: async () => ({ user: USER, bots: [BOT], hasModelKey: true }),
    getUsage: async () => view([{ five: [40, null], at: Date.now() }]),
    getNotificationSettings: async () => PREFS,
    updateNotificationSettings,
  });
  show(() => null, { client });
  await screen.findByRole("group", { name: "Warn me" });
  const level = (limit: string) => screen.getByRole("combobox", { name: limit }).textContent;
  expect(level("5-hour limit")).toBe("20% left");
  expect(level("Weekly limit")).toBe("Off");

  await choose("10% left", "Weekly limit");
  await waitFor(() => expect(level("Weekly limit")).toBe("10% left"));
  expect(updateNotificationSettings).toHaveBeenLastCalledWith({ weeklyWarning: 10 });
  await choose("Off", "5-hour limit");
  await waitFor(() => expect(level("5-hour limit")).toBe("Off"));
  expect(updateNotificationSettings).toHaveBeenLastCalledWith({ fiveHourWarning: null });
  expect(level("Weekly limit")).toBe("10% left");

  fail = true;
  await choose("50% left", "5-hour limit");
  const retry = await screen.findByRole("button", { name: "Try again" });
  expect(level("5-hour limit")).toBe("Off");
  fail = false;
  fireEvent.click(retry);
  await waitFor(() => expect(level("5-hour limit")).toBe("50% left"));
  await waitFor(() => expect(saved).toMatchObject({ fiveHourWarning: 50, weeklyWarning: 10 }));
});

function showRing(data: ReturnType<typeof view>) {
  const navigate = vi.fn();
  const client = fakeClient({
    me: async () => ({ user: USER, bots: [BOT], hasModelKey: true }),
    listBots: async () => [BOT, { ...BOT, id: "bot_2", name: "Research Bot" }],
    getUsage: async (days: number) => (days === 1 ? data : null),
  });
  render(
    <Providers client={client}>
      <Signed>
        <NavigationProvider value={{ pathname: "/desk", search: {}, hash: "", navigate, back: vi.fn() }}>
          <UsageSlot />
        </NavigationProvider>
      </Signed>
    </Providers>,
  );
  return navigate;
}

it("opens Usage from the ring and separates local Runs from the remaining Desktop limits", async () => {
  clock();
  const data = view([{ five: [33, NOW + HOUR], week: [100, NOW + DAY] }]);
  data.bots.runs.push({ botId: "bot_2", day: "2026-12-28", runs: 1 });
  const navigate = showRing(data);
  fireEvent.click(await screen.findByRole("button", { name: "Usage" }));
  await screen.findByText("Claude Code");
  expect(meter("Claude Code 5-hour limit")).toBe("67% left");
  expect(meter("Claude Code weekly limit")).toBe("0% left");
  expect(page()).toContain("Checked 17:00");
  expect(page()).toContain("Resets 18:00");
  expect(page()).toContain("Chief of Staff");
  expect(page()).toContain("3 runs");
  expect(page()).toContain("Research Bot");
  expect(page()).toContain("1 run");
  expect(page()).not.toMatch(/% used|\$/);
  await pass(HOUR);
  expect(page()).toContain("Waiting for next check");
  expect(page()).not.toContain("67%");
  fireEvent.click(screen.getByRole("button", { name: "Open Usage" }));
  expect(navigate).toHaveBeenCalledWith({ pathname: "/desk", search: { settings: "usage" } }, undefined);
  await waitFor(() => expect(screen.queryByText("Open Usage")).toBeNull());
});

it("uses the configured Run Limit when no Desktop reports limits", async () => {
  clock();
  const data = view([]);
  Object.assign(data.bots.runs[0]!, { runsPerDay: 12 });
  showRing(data);
  const trigger = await screen.findByRole("button", { name: "Usage" });
  await waitFor(() => {
    const arc = trigger.querySelector('[data-slot="usage-ring-fill"]')?.getAttribute("stroke-dasharray");
    expect(Number(arc?.split(" ")[0])).toBeCloseTo(42.41, 2);
  });
  fireEvent.click(trigger);
  await screen.findByText("3 runs");
  expect(screen.queryByRole("meter")).toBeNull();
});

it("shows a full ring on a day without Runs, because nothing is used", async () => {
  clock();
  const data = view([]);
  data.bots.runs = [];
  showRing(data);
  const trigger = await screen.findByRole("button", { name: "Usage" });
  await waitFor(() => {
    const arc = trigger.querySelector('[data-slot="usage-ring-fill"]')?.getAttribute("stroke-dasharray");
    expect(Number(arc?.split(" ")[0])).toBeCloseTo(56.55, 2);
  });
  fireEvent.click(trigger);
  await screen.findByText("No runs today");
});
