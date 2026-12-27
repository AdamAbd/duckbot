import { z } from "zod";
import { addDays, fromLocal, toLocal } from "./time";

/**
 * Routine schedule expression: 5-field cron (`minute hour day-of-month month day-of-week`)
 * evaluated in the local wall clock of an IANA timezone, never in UTC (cloudflare.md
 * "Routines and Timezones"). `Agent.schedule()` gets the absolute `Date` this module computes.
 *
 * Supported field syntax: `*`, `n`, `a-b`, `*\/s`, `a-b/s`, and comma lists. Day-of-week uses
 * 0-6 (Sunday = 0; 7 is also Sunday). When both day fields are restricted, a day matches if
 * either matches (standard cron rule).
 *
 * Minimum cadence is hourly (harness.md §4): the minute field must be one fixed value.
 */

export interface ParsedSchedule {
  minutes: number[];
  hours: number[];
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
  domRestricted: boolean;
  dowRestricted: boolean;
}

export class ScheduleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScheduleError";
  }
}

function parseField(field: string, min: number, max: number, name: string): { values: number[]; restricted: boolean } {
  const out = new Set<number>();
  for (const part of field.split(",")) {
    const m = /^(\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part.trim());
    if (!m) throw new ScheduleError(`Invalid ${name} field "${field}"`);
    const step = m[4] ? Number(m[4]) : 1;
    if (step < 1) throw new ScheduleError(`Invalid step in ${name} field`);
    let start: number;
    let end: number;
    if (m[1] === "*") {
      start = min;
      end = max;
    } else {
      start = Number(m[2]);
      end = m[3] !== undefined ? Number(m[3]) : m[4] ? max : start;
    }
    if (start < min || end > max || start > end) {
      throw new ScheduleError(`${name} value out of range ${min}-${max} in "${field}"`);
    }
    for (let v = start; v <= end; v += step) out.add(v);
  }
  return { values: [...out].sort((a, b) => a - b), restricted: field.trim() !== "*" };
}

export function parseSchedule(expression: string): ParsedSchedule {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) throw new ScheduleError("A schedule needs 5 fields: minute hour day month weekday");
  const [mi, ho, dom, mo, dow] = fields as [string, string, string, string, string];
  const minutes = parseField(mi, 0, 59, "minute");
  const hours = parseField(ho, 0, 23, "hour");
  const days = parseField(dom, 1, 31, "day-of-month");
  const months = parseField(mo, 1, 12, "month");
  const weekdays = parseField(dow, 0, 7, "day-of-week");
  return {
    minutes: minutes.values,
    hours: hours.values,
    daysOfMonth: new Set(days.values),
    months: new Set(months.values),
    daysOfWeek: new Set(weekdays.values.map((d) => (d === 7 ? 0 : d))),
    domRestricted: days.restricted,
    dowRestricted: weekdays.restricted,
  };
}

/** True when the schedule fires at most once per hour (minimum Routine cadence). */
export function isHourlyOrSlower(parsed: ParsedSchedule): boolean {
  return parsed.minutes.length === 1;
}

export const ScheduleExpression = z.string().superRefine((value, ctx) => {
  try {
    const parsed = parseSchedule(value);
    if (!isHourlyOrSlower(parsed)) {
      ctx.addIssue({ code: "custom", message: "A Routine can run at most once per hour" });
    }
  } catch (error) {
    ctx.addIssue({ code: "custom", message: (error as Error).message });
  }
});

function dayMatches(p: ParsedSchedule, day: number, weekday: number, month: number): boolean {
  if (!p.months.has(month)) return false;
  const domOk = p.daysOfMonth.has(day);
  const dowOk = p.daysOfWeek.has(weekday);
  if (p.domRestricted && p.dowRestricted) return domOk || dowOk;
  if (p.domRestricted) return domOk;
  if (p.dowRestricted) return dowOk;
  return true;
}

/** Search horizon. Leap-day-only schedules (`0 9 29 2 *`) need up to 8 years. */
const MAX_DAYS = 366 * 8 + 2;

/**
 * Next fire time strictly after `after`, as an absolute instant.
 *
 * - Each local wall time fires once. On a fall-back night the first occurrence fires.
 * - A wall time inside a spring-forward gap fires once, shifted forward by the gap.
 * - Returns `null` when the schedule can never fire (for example, `0 9 31 2 *`).
 */
export function nextFireTime(expression: string | ParsedSchedule, timeZone: string, after: Date): Date | null {
  const p = typeof expression === "string" ? parseSchedule(expression) : expression;
  const afterMs = after.getTime();
  const start = toLocal(afterMs, timeZone);
  // Start one day early: a shifted gap time on the previous local day can still be in the future.
  for (let i = -1; i <= MAX_DAYS; i += 1) {
    const d = addDays(start, i);
    if (!dayMatches(p, d.day, d.weekday, d.month)) continue;
    for (const hour of p.hours) {
      for (const minute of p.minutes) {
        const instant = fromLocal({ year: d.year, month: d.month, day: d.day, hour, minute }, timeZone);
        if (instant.getTime() > afterMs) return instant;
      }
    }
  }
  return null;
}

/** A schedule with a next time. For example, 31 February never comes. */
export const FiringSchedule = ScheduleExpression.refine(
  (value) => !ScheduleExpression.safeParse(value).success || nextFireTime(value, "UTC", new Date(0)) !== null,
  { error: "This schedule has no date on which it can run" },
);

/** All fire times in `[from, to)`, in order. Used by the read-only week-strip agenda. */
export function fireTimesBetween(expression: string, timeZone: string, from: Date, to: Date, limit = 500): Date[] {
  const parsed = parseSchedule(expression);
  const out: Date[] = [];
  let cursor = new Date(from.getTime() - 1);
  while (out.length < limit) {
    const next = nextFireTime(parsed, timeZone, cursor);
    if (!next || next.getTime() >= to.getTime()) break;
    out.push(next);
    cursor = next;
  }
  return out;
}
