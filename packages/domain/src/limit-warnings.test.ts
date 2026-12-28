import { describe, expect, it } from "vite-plus/test";
import { changeNotificationSettings, NotificationSettings } from "./notifications";
import { limitWarnings, type CodingAgentUsageSnapshot, type LimitWarning, type WarningLevel } from "./usage";

const HOUR = 3_600_000;
const START = Date.parse("2026-12-28T08:00:00Z");
const RESET = START + 4 * HOUR;

/** Checks of the 5-hour limit in order, as the server gets them. It gives the percent left of each new warning. */
function account() {
  let warnings: LimitWarning[] = [];
  let now = START;
  return {
    at: (ms: number) => void (now = ms),
    check(
      used: number,
      { on = "mac", resetsAt = RESET as number | null, level = 20 as WarningLevel } = {},
      extra: Partial<CodingAgentUsageSnapshot> = {},
    ) {
      now += 60_000;
      const snapshot: CodingAgentUsageSnapshot = {
        desktopId: on,
        agent: "codex",
        fiveHourPercent: used,
        sevenDayPercent: null,
        fiveHourResetsAt: resetsAt === null ? null : new Date(resetsAt).toISOString(),
        sevenDayResetsAt: null,
        checkedAt: new Date(now).toISOString(),
        ...extra,
      };
      const result = limitWarnings(snapshot, { fiveHour: level, weekly: 20 }, warnings, now);
      // The server saves the list as JSON.
      warnings = JSON.parse(JSON.stringify(result.warnings)) as LimitWarning[];
      return result.due.map((d) => (d.limit === "fiveHour" ? d.left : `weekly ${d.left}`));
    },
  };
}

describe("Warning of a Coding Agent limit", () => {
  it("comes at the level, with the percent that the page shows", () => {
    const a = account();
    expect(a.check(79)).toEqual([]);
    expect(a.check(79.9)).toEqual([]); // The page shows 21% left.
    expect(a.check(80)).toEqual([20]);
  });

  it("comes one time until the limit resets, also with a changed level", () => {
    const a = account();
    expect(a.check(55, { level: 50 })).toEqual([45]);
    expect(a.check(81)).toEqual([]);
    expect(a.check(95, { level: 10 })).toEqual([]);
    a.at(RESET + 10 * 60_000);
    const next = { resetsAt: RESET + 5 * HOUR };
    expect(a.check(5, next)).toEqual([]);
    expect(a.check(85, next)).toEqual([15]);
    expect(a.check(86, next)).toEqual([]);
  });

  it("comes at the next check when the User raises the level", () => {
    const a = account();
    expect(a.check(85, { level: null })).toEqual([]);
    expect(a.check(85, { level: 10 })).toEqual([]);
    expect(a.check(85, { level: 30 })).toEqual([15]);
  });

  it("is separate for each limit and Coding Agent", () => {
    const a = account();
    expect(a.check(80, {}, { sevenDayPercent: 90 })).toEqual([20, "weekly 10"]);
    expect(a.check(81, {}, { sevenDayPercent: 91 })).toEqual([]);
    expect(a.check(82, {}, { agent: "claude-code" })).toEqual([18]);
    expect(a.check(82, { level: null }, { agent: "agy", sevenDayPercent: 90 })).toEqual(["weekly 10"]);
  });

  it("comes one time for two computers with one account, and one time for each of two accounts", () => {
    const a = account();
    expect(a.check(80)).toEqual([20]);
    expect(a.check(81, { on: "linux", resetsAt: RESET + 2_000 })).toEqual([]);
    expect(a.check(81, { on: "other", resetsAt: RESET - HOUR })).toEqual([19]);
    expect(a.check(82)).toEqual([]);
  });

  it("does not come for a limit that started again after the check", () => {
    expect(account().check(90, { resetsAt: START - HOUR })).toEqual([]);
  });

  describe("without a reset time", () => {
    const none = { resetsAt: null };
    it("comes again only after the used percent goes down", () => {
      const a = account();
      expect(a.check(80, none)).toEqual([20]);
      expect(a.check(90, none)).toEqual([]);
      expect(a.check(90, { ...none, on: "linux" })).toEqual([]);
      expect(a.check(3, none)).toEqual([]);
      expect(a.check(85, none)).toEqual([15]);
      expect(a.check(86, none)).toEqual([]);
    });
    it("comes again one full length after the warning", () => {
      const a = account();
      expect(a.check(80, none)).toEqual([20]);
      a.at(START + 5 * HOUR + 10 * 60_000);
      expect(a.check(80, none)).toEqual([20]);
    });
    it("does not repeat when two accounts take turns", () => {
      const a = account();
      expect(a.check(85, none)).toEqual([15]);
      expect(a.check(30, { ...none, on: "linux" })).toEqual([]);
      expect(a.check(86, none)).toEqual([]);
      expect(a.check(81, { ...none, on: "linux" })).toEqual([19]);
      expect(a.check(82, { ...none, on: "linux" })).toEqual([]);
      expect(a.check(87, none)).toEqual([]);
    });
    it("does not repeat when only some checks have the time", () => {
      const a = account();
      expect(a.check(80)).toEqual([20]);
      expect(a.check(81, none)).toEqual([]);
      expect(a.check(82)).toEqual([]);
    });
  });
});

describe("Saved warning levels", () => {
  const levels = (saved: unknown) => {
    const { fiveHourWarning, weeklyWarning, usageWarning } = NotificationSettings.parse(saved);
    return [fiveHourWarning, weeklyWarning, usageWarning];
  };
  it("start at 20% left, and keep the switch of an earlier version", () => {
    expect(levels({})).toEqual([20, 20, true]);
    expect(levels({ usageWarning: true })).toEqual([20, 20, true]);
    expect(levels({ usageWarning: false })).toEqual([null, null, false]);
    expect(levels({ usageWarning: true, fiveHourWarning: null, weeklyWarning: 10 })).toEqual([null, 10, true]);
  });

  it("survive an earlier app", () => {
    const saved = NotificationSettings.parse({ fiveHourWarning: 10, weeklyWarning: null });
    expect(changeNotificationSettings(saved, { usageWarning: true })).toEqual(saved);
    expect(changeNotificationSettings(saved, { needsYou: false })).toEqual({ ...saved, needsYou: false });
    const off = changeNotificationSettings(saved, { usageWarning: false });
    expect(off).toMatchObject({ fiveHourWarning: null, weeklyWarning: null, usageWarning: false });
    expect(changeNotificationSettings(off, { usageWarning: true })).toMatchObject({
      fiveHourWarning: 20,
      weeklyWarning: 20,
    });
    expect(changeNotificationSettings(off, { weeklyWarning: 50 })).toMatchObject({
      fiveHourWarning: null,
      weeklyWarning: 50,
      usageWarning: true,
    });
  });
});
