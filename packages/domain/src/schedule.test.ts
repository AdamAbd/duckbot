import { describe, expect, it } from "vite-plus/test";
import { fakeClock, HOUR_MS } from "./clock";
import { nextDreamingRun, nextHeartbeat, nextRoutineRun, isInQuietHours, DEFAULT_QUIET_HOURS } from "./proactivity";
import { fireTimesBetween, isHourlyOrSlower, nextFireTime, parseSchedule, ScheduleExpression } from "./schedule";
import { fromLocal, localDayKey, toLocal } from "./time";

const NY = "America/New_York";
const BERLIN = "Europe/Berlin";
const JAKARTA = "Asia/Jakarta";

describe("nextFireTime", () => {
  it("fires a 07:00 Routine at 07:00 local time, not UTC", () => {
    const next = nextFireTime("0 7 * * *", JAKARTA, new Date("2026-12-11T00:30:00Z"));
    // 07:00 WIB = 00:00 UTC next day (UTC+7).
    expect(next?.toISOString()).toBe("2026-12-12T00:00:00.000Z");
  });

  it("keeps 07:00 local across the US spring-forward transition", () => {
    // 2027-03-14 is the spring-forward day in America/New_York.
    const before = nextFireTime("0 7 * * *", NY, new Date("2027-03-13T13:00:00Z"));
    const after = nextFireTime("0 7 * * *", NY, before!);
    expect(before?.toISOString()).toBe("2027-03-14T11:00:00.000Z"); // 07:00 EDT (UTC-4)
    expect(toLocal(before!, NY)).toMatchObject({ hour: 7, minute: 0 });
    expect(after?.toISOString()).toBe("2027-03-15T11:00:00.000Z");
    // The day before uses EST (UTC-5).
    expect(nextFireTime("0 7 * * *", NY, new Date("2027-03-12T13:00:00Z"))?.toISOString()).toBe(
      "2027-03-13T12:00:00.000Z",
    );
  });

  it("keeps 07:00 local across the US fall-back transition", () => {
    // 2026-11-01 is the fall-back day in America/New_York.
    const runs = fireTimesBetween("0 7 * * *", NY, new Date("2026-10-31T00:00:00Z"), new Date("2026-11-03T00:00:00Z"));
    expect(runs.map((d) => d.toISOString())).toEqual([
      "2026-10-31T11:00:00.000Z", // EDT
      "2026-11-01T12:00:00.000Z", // EST
      "2026-11-02T12:00:00.000Z",
    ]);
  });

  it("shifts a wall time inside the spring-forward gap forward once", () => {
    // 02:30 does not exist on 2027-03-14 in New York; it runs at 03:30 EDT.
    const next = nextFireTime("30 2 * * *", NY, new Date("2027-03-14T05:00:00Z"));
    expect(next?.toISOString()).toBe("2027-03-14T07:30:00.000Z");
    expect(toLocal(next!, NY)).toMatchObject({ hour: 3, minute: 30 });
    const following = nextFireTime("30 2 * * *", NY, next!);
    expect(following?.toISOString()).toBe("2027-03-15T06:30:00.000Z");
  });

  it("fires an ambiguous fall-back wall time once (first occurrence)", () => {
    // 01:30 happens twice on 2026-11-01 in New York.
    const runs = fireTimesBetween("30 1 * * *", NY, new Date("2026-11-01T00:00:00Z"), new Date("2026-11-02T00:00:00Z"));
    expect(runs.map((d) => d.toISOString())).toEqual(["2026-11-01T05:30:00.000Z"]);
  });

  it("runs hourly schedules through the gap without duplicates", () => {
    const runs = fireTimesBetween(
      "0 * * * *",
      BERLIN,
      new Date("2027-03-28T00:00:00Z"),
      new Date("2027-03-28T03:00:00Z"),
    );
    // Berlin skips 02:00-03:00 local on 2027-03-28 (01:00Z).
    expect(runs.map((d) => d.toISOString())).toEqual([
      "2027-03-28T00:00:00.000Z",
      "2027-03-28T01:00:00.000Z",
      "2027-03-28T02:00:00.000Z",
    ]);
    expect(new Set(runs.map((r) => r.getTime())).size).toBe(runs.length);
  });

  it("supports weekday, list, range, and step fields", () => {
    // Mon-Fri 09:15 in Berlin; 2026-12-11 is a Friday.
    const next = nextFireTime("15 9 * * 1-5", BERLIN, new Date("2026-12-11T09:00:00Z"));
    expect(next?.toISOString()).toBe("2026-12-14T08:15:00.000Z"); // Monday, CET (UTC+1)
    expect(parseSchedule("0 */6 * * *").hours).toEqual([0, 6, 12, 18]);
    expect(parseSchedule("0 8,12-14 * * 7").daysOfWeek.has(0)).toBe(true);
  });

  it("uses OR semantics when day-of-month and day-of-week are both restricted", () => {
    const next = nextFireTime("0 9 1 * 1", "UTC", new Date("2026-12-11T00:00:00Z"));
    expect(next?.toISOString()).toBe("2026-12-14T09:00:00.000Z"); // next Monday before the 1st
  });

  it("returns null for a schedule that never fires", () => {
    expect(nextFireTime("0 9 31 2 *", "UTC", new Date("2026-01-01T00:00:00Z"))).toBeNull();
  });

  it("finds leap-day schedules", () => {
    expect(nextFireTime("0 9 29 2 *", "UTC", new Date("2026-03-01T00:00:00Z"))?.toISOString()).toBe(
      "2028-02-29T09:00:00.000Z",
    );
  });

  it("enforces the hourly minimum cadence", () => {
    expect(isHourlyOrSlower(parseSchedule("0 * * * *"))).toBe(true);
    expect(isHourlyOrSlower(parseSchedule("*/5 * * * *"))).toBe(false);
    expect(ScheduleExpression.safeParse("*/15 * * * *").success).toBe(false);
    expect(ScheduleExpression.safeParse("0 7 * * *").success).toBe(true);
    expect(ScheduleExpression.safeParse("0 7 * *").success).toBe(false);
    expect(ScheduleExpression.safeParse("0 25 * * *").success).toBe(false);
  });
});

describe("Routine, Dreaming, Heartbeat with a fake clock", () => {
  it("recomputes the next Routine Run when the timezone changes", () => {
    const now = new Date("2026-12-11T00:00:00Z");
    const base = { schedule: "0 7 * * *", status: "active" as const };
    expect(nextRoutineRun({ ...base, timezone: JAKARTA }, now)?.toISOString()).toBe("2026-12-12T00:00:00.000Z");
    expect(nextRoutineRun({ ...base, timezone: BERLIN }, now)?.toISOString()).toBe("2026-12-11T06:00:00.000Z");
    expect(nextRoutineRun({ ...base, timezone: BERLIN, status: "paused" }, now)).toBeNull();
  });

  it("schedules Dreaming at 03:00 local", () => {
    const next = nextDreamingRun(NY, new Date("2026-12-11T12:00:00Z"));
    expect(toLocal(next, NY)).toMatchObject({ hour: 3, minute: 0, day: 12 });
  });

  it("pauses Heartbeat during quiet hours 22:00-07:00", () => {
    const clock = fakeClock("2026-12-11T19:00:00Z"); // 20:00 Berlin
    const settings = { enabled: true, quietHours: DEFAULT_QUIET_HOURS };
    const next = nextHeartbeat(settings, BERLIN, clock);
    // 20:00 + 4h = 00:00 local (quiet) -> moved to 07:00 local next day.
    expect(next?.toISOString()).toBe("2026-12-12T06:00:00.000Z");
    expect(isInQuietHours(new Date("2026-12-11T21:30:00Z"), BERLIN, DEFAULT_QUIET_HOURS)).toBe(true);
    expect(isInQuietHours(new Date("2026-12-11T10:00:00Z"), BERLIN, DEFAULT_QUIET_HOURS)).toBe(false);
  });

  it("keeps quiet hours on the local clock over midnight and both changes of the clock (#237)", () => {
    const quiet = (at: string, zone: string, start = "22:00", end = "07:00") =>
      isInQuietHours(fakeClock(at).now(), zone, { start, end });
    // Jakarta is UTC+7. The start is in the range, and the end is not.
    expect(quiet("2026-12-11T14:59:59Z", JAKARTA)).toBe(false);
    expect(quiet("2026-12-11T15:00:00Z", JAKARTA)).toBe(true);
    expect(quiet("2026-12-11T17:00:00Z", JAKARTA)).toBe(true);
    expect(quiet("2026-12-11T23:59:59Z", JAKARTA)).toBe(true);
    expect(quiet("2026-12-12T00:00:00Z", JAKARTA)).toBe(false);
    // New York, spring: 07:00 is 11:00Z on the day of the change, and it was 12:00Z the day before.
    expect(quiet("2027-03-13T11:59:00Z", NY)).toBe(true);
    expect(quiet("2027-03-14T10:59:00Z", NY)).toBe(true);
    expect(quiet("2027-03-14T11:00:00Z", NY)).toBe(false);
    // 02:00 to 03:00 does not exist on that day.
    expect(quiet("2027-03-14T06:59:00Z", NY, "02:00", "03:00")).toBe(false);
    expect(quiet("2027-03-14T07:00:00Z", NY, "02:00", "03:00")).toBe(false);
    // New York, autumn: 07:00 is 12:00Z on the day of the change.
    expect(quiet("2026-11-01T11:59:00Z", NY)).toBe(true);
    expect(quiet("2026-11-01T12:00:00Z", NY)).toBe(false);
    // 01:00 to 02:00 comes two times on that day.
    expect(quiet("2026-11-01T05:30:00Z", NY, "01:00", "02:00")).toBe(true);
    expect(quiet("2026-11-01T06:30:00Z", NY, "01:00", "02:00")).toBe(true);
    expect(quiet("2026-11-01T07:00:00Z", NY, "01:00", "02:00")).toBe(false);
    // The same start and end is no range.
    expect(quiet("2026-12-11T15:00:00Z", JAKARTA, "22:00", "22:00")).toBe(false);
  });

  it("runs Heartbeat every 4 hours outside quiet hours", () => {
    const clock = fakeClock("2026-12-11T08:00:00Z"); // 09:00 Berlin
    const settings = { enabled: true, quietHours: DEFAULT_QUIET_HOURS };
    const first = nextHeartbeat(settings, BERLIN, clock)!;
    expect(first.getTime() - clock.now().getTime()).toBe(4 * HOUR_MS);
    clock.set(first);
    const second = nextHeartbeat(settings, BERLIN, clock, first)!;
    expect(second.getTime() - first.getTime()).toBe(4 * HOUR_MS);
    expect(nextHeartbeat({ ...settings, enabled: false }, BERLIN, clock)).toBeNull();
  });
});

describe("time helpers", () => {
  it("round-trips local wall time", () => {
    const t = fromLocal({ year: 2026, month: 7, day: 1, hour: 9, minute: 30 }, BERLIN);
    expect(t.toISOString()).toBe("2026-07-01T07:30:00.000Z");
    expect(localDayKey(new Date("2026-12-11T23:30:00Z"), JAKARTA)).toBe("2026-12-12");
  });
});
