import { ApiError, useBots } from "@duckbot/data";
import type { Bot } from "@duckbot/domain";
import type { DuckCharacter } from "@duckbot/ui";
import { useEffect, useState } from "react";
import { useSession } from "../../app/session";

/**
 * Small helpers shared by the Wave 3-F3 screens (Desk, Routines, Tasks, Memory). Times are always
 * shown in the User's timezone (`Account` setting), 24-hour, never with seconds.
 */

const CHARACTERS: readonly DuckCharacter[] = ["chief-of-staff", "code-bot", "research-bot"];

export function characterOf(bot: Pick<Bot, "slug" | "role"> | undefined): DuckCharacter {
  if (!bot) return "chief-of-staff";
  if ((CHARACTERS as readonly string[]).includes(bot.slug)) return bot.slug as DuckCharacter;
  return bot.role === "chief-of-staff" ? "chief-of-staff" : "research-bot";
}

/** Why an answer failed. The server gives a short reason for a refusal. */
export function answerError(error: unknown, fallback: string): string {
  return error instanceof ApiError && error.status >= 400 && error.status < 500 ? error.message : fallback;
}

export function useTimezone(): string {
  return useSession().me?.user.timezone ?? "UTC";
}

/** Bots of the User by id and by slug. */
export function useBotIndex() {
  const bots = useBots();
  const list = bots.data ?? [];
  const byId = new Map(list.map((b) => [b.id, b]));
  const bySlug = new Map(list.map((b) => [b.slug, b]));
  return { list, byId, bySlug, loading: bots.isLoading };
}

export function hm(iso: string | Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
    typeof iso === "string" ? new Date(iso) : iso,
  );
}

/** `2026-12-08` in the User's zone. */
export function dayKey(at: string | Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(typeof at === "string" ? new Date(at) : at);
  return parts;
}

/** `Tue 8 Dec` for a `YYYY-MM-DD` key. */
export function shortDay(key: string): string {
  const d = new Date(`${key}T12:00:00Z`);
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" })
    .format(d)
    .replace(",", "");
}

export function addDays(key: string, days: number): string {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Minutes east of UTC of a zone at an instant. */
function offsetMinutes(at: Date, timeZone: string): number {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at);
  const n = (t: string) => Number(p.find((x) => x.type === t)?.value);
  const asUtc = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour") % 24, n("minute"));
  return Math.round((asUtc - at.getTime()) / 60_000);
}

/** The instant of local midnight that starts `key` in `timeZone`. */
export function startOfLocalDay(key: string, timeZone: string): Date {
  const guess = new Date(`${key}T00:00:00Z`);
  const first = new Date(guess.getTime() - offsetMinutes(guess, timeZone) * 60_000);
  return new Date(guess.getTime() - offsetMinutes(first, timeZone) * 60_000);
}

export function routineWeek(week: string, tz: string) {
  return { from: startOfLocalDay(week, tz).toISOString(), to: startOfLocalDay(addDays(week, 7), tz).toISOString() };
}

/** Monday of the week that holds `key`. */
export function mondayOf(key: string): string {
  const d = new Date(`${key}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  return addDays(key, -dow);
}

/** `7 – 13 Dec 2026` (or `29 Dec 2026 – 4 Jan 2027` across years). */
export function rangeLabel(from: string, to: string): string {
  const f = new Date(`${from}T12:00:00Z`);
  const t = new Date(`${to}T12:00:00Z`);
  const fmt = (d: Date, o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...o }).format(d);
  if (f.getUTCFullYear() !== t.getUTCFullYear())
    return `${fmt(f, { day: "numeric", month: "short", year: "numeric" })} – ${fmt(t, { day: "numeric", month: "short", year: "numeric" })}`;
  if (f.getUTCMonth() !== t.getUTCMonth())
    return `${fmt(f, { day: "numeric", month: "short" })} – ${fmt(t, { day: "numeric", month: "short", year: "numeric" })}`;
  return `${f.getUTCDate()} – ${fmt(t, { day: "numeric", month: "short", year: "numeric" })}`;
}

/** The current time, updated when `at` passes, so an expired Approval loses its buttons. */
export function useNowAt(at: string | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const wait = at ? Date.parse(at) - Date.now() : -1;
    if (wait < 0) return;
    const timer = setTimeout(() => setNow(Date.now()), wait + 50);
    return () => clearTimeout(timer);
  }, [at]);
  return now;
}

/** The current time. It ticks for a work timer, an Approval expiry, or a new day. */
export function useNow(intervalMs: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (intervalMs === null) return;
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
