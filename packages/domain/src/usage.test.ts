import { describe, expect, it } from "vite-plus/test";
import { LIMIT_WINDOW_MS, limitState, usageDays, UsageView } from "./usage";

const H = 3_600_000;
const DAY = 24 * H;
const T = Date.parse("2026-12-28T10:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

/** A limit checked at T. `resetsIn` counts from the check. */
const weekly = (usedPercent: number, resetsIn: number | null, now = T) =>
  limitState(
    {
      usedPercent,
      resetsAt: resetsIn === null ? null : iso(T + resetsIn),
      checkedAt: iso(T),
      windowMs: LIMIT_WINDOW_MS.weekly,
    },
    now,
  );

describe("limitState", () => {
  it("turns the percent used of the vendor into the percent left", () => {
    expect(weekly(33, 5 * DAY)).toMatchObject({ kind: "left", left: 67, resetsAt: T + 5 * DAY });
    expect(weekly(0, 5 * DAY)).toMatchObject({ left: 100, runsOutAt: null });
    // Only a limit that the User reached is at zero.
    expect(weekly(99.6, 5 * DAY)).toMatchObject({ left: 1 });
    expect(weekly(100, 5 * DAY)).toMatchObject({ left: 0, runsOutAt: null });
  });

  it("compares the use with an even pace at the time of the check", () => {
    // Two of seven days passed.
    const state = weekly(50, 5 * DAY);
    expect(state).toMatchObject({ left: 50, runsOutAt: T + 2 * DAY });
    expect(state.kind === "left" && state.evenLeft).toBeCloseTo((5 / 7) * 100);
    // Slower than an even pace, and exactly even.
    expect(weekly(20, 5 * DAY)).toMatchObject({ runsOutAt: null });
    expect(weekly(50, 3.5 * DAY)).toMatchObject({ evenLeft: 50, runsOutAt: null });
    // The page waits for the next check: nothing moves.
    expect(weekly(50, 5 * DAY, T + DAY)).toEqual(state);
  });

  it("gives no pace for a limit that just started", () => {
    expect(weekly(1, 7 * DAY)).toMatchObject({ left: 99, evenLeft: 100, runsOutAt: null });
    expect(weekly(5, 7 * DAY - H)).toMatchObject({ runsOutAt: null });
    expect(weekly(10, 7 * DAY - 9 * H)).toMatchObject({ runsOutAt: T + 9 * H * 9 });
  });

  it("removes the number at the reset time", () => {
    expect(weekly(50, H, T + H - 1).kind).toBe("left");
    expect(weekly(50, H, T + H)).toEqual({ kind: "reset" });
  });

  it("accepts an old value with no reset time or a wrong one", () => {
    // Seconds in place of milliseconds, and a time that is too late.
    for (const wrong of [null, T / 1000 - T, 60 * DAY]) {
      const state = weekly(40, wrong);
      expect(state).toMatchObject({ left: 60, resetsAt: null, evenLeft: null, runsOutAt: null });
      expect(weekly(40, wrong, T + 7 * DAY)).toEqual({ kind: "reset" });
    }
  });
});

it("reads the answer of an earlier server, without the paired Desktops and the Runs", () => {
  const view = {
    bots: { days: [], rows: [] },
    codingAgents: { source: "desktop-statusline", status: "unavailable", snapshots: [] },
  };
  expect(UsageView.parse(view).codingAgents.desktops).toEqual([]);
  expect(UsageView.parse(view).bots.runs).toEqual([]);
});

describe("usageDays", () => {
  it("gives the local days of the account, today last", () => {
    const now = Date.parse("2026-12-31T18:00:00Z");
    expect(usageDays(now, 1, "UTC")).toEqual(["2026-12-31"]);
    expect(usageDays(now, 3, "Asia/Jakarta")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
  });

  it("does not skip or repeat a day when the clocks change", () => {
    // 00:30 after a day of 23 hours, and 23:30 on a day of 25 hours.
    expect(usageDays(Date.parse("2026-03-09T04:30:00Z"), 3, "America/New_York")).toEqual([
      "2026-03-07",
      "2026-03-08",
      "2026-03-09",
    ]);
    expect(usageDays(Date.parse("2026-11-02T04:30:00Z"), 3, "America/New_York")).toEqual([
      "2026-10-30",
      "2026-10-31",
      "2026-11-01",
    ]);
  });
});
