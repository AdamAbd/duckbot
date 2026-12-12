/**
 * Pure IANA-timezone helpers built on `Intl` only (no platform dependencies).
 * Used by Routine, Heartbeat, Dreaming, and daily Run budgets.
 */

export interface LocalDateTime {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number; // 0-59
  second: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** Wall-clock time in `timeZone` for an absolute instant. */
export function toLocal(instant: Date | number, timeZone: string): LocalDateTime {
  const parts = formatterFor(timeZone).formatToParts(new Date(instant));
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour") % 24,
    minute: get("minute"),
    second: get("second"),
  };
}

/** Offset of `timeZone` from UTC at `instant`, in milliseconds (local - UTC). */
export function offsetAt(instant: number, timeZone: string): number {
  const l = toLocal(instant, timeZone);
  const asUtc = Date.UTC(l.year, l.month - 1, l.day, l.hour, l.minute, l.second);
  return asUtc - Math.floor(instant / 1000) * 1000;
}

function sameWallTime(a: LocalDateTime, b: Omit<LocalDateTime, "second">): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day && a.hour === b.hour && a.minute === b.minute;
}

/**
 * Absolute instant for a local wall time in `timeZone`.
 *
 * DST rules:
 * - Ambiguous time (clocks go back, time happens twice): returns the first occurrence.
 * - Missing time (clocks go forward, time never happens): shifts forward by the gap length
 *   (for example, 02:30 on a spring-forward night becomes 03:30).
 */
export function fromLocal(local: Omit<LocalDateTime, "second">, timeZone: string): Date {
  const guess = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
  const offsetBefore = offsetAt(guess - 36 * 3_600_000, timeZone);
  const offsetAfter = offsetAt(guess + 36 * 3_600_000, timeZone);
  const candidates = [...new Set([offsetBefore, offsetAfter, offsetAt(guess, timeZone)])]
    .map((offset) => guess - offset)
    .filter((t) => sameWallTime(toLocal(t, timeZone), local))
    .sort((a, b) => a - b);
  if (candidates.length > 0) return new Date(candidates[0]!);
  // Gap: the pre-transition offset lands after the gap, which is the shifted-forward wall time.
  return new Date(guess - offsetBefore);
}

/** `YYYY-MM-DD` for the local calendar day of `instant` in `timeZone`. */
export function localDayKey(instant: Date | number, timeZone: string): string {
  const l = toLocal(instant, timeZone);
  return `${l.year}-${String(l.month).padStart(2, "0")}-${String(l.day).padStart(2, "0")}`;
}

/** Add `days` to a calendar date (pure calendar math, no timezone). */
export function addDays(
  date: { year: number; month: number; day: number },
  days: number,
): { year: number; month: number; day: number; weekday: number } {
  const d = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), weekday: d.getUTCDay() };
}

/** Parse `HH:MM` (24-hour) into minutes since midnight. */
export function parseHhMm(value: string): number {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!m) throw new Error(`Invalid time "${value}", expected HH:MM`);
  return Number(m[1]) * 60 + Number(m[2]);
}
