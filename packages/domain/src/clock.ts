/**
 * Injectable clock. Every Routine, Heartbeat, Dreaming, Approval-expiry, and Lease rule takes a
 * `Clock` (or a `Date`) so tests can run with a fake clock (AGENTS.md §4).
 */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

/** A clock that returns a fixed time until `set` or `advance` moves it. */
export function fakeClock(start: Date | string | number): Clock & {
  set(next: Date | string | number): void;
  advance(ms: number): void;
} {
  let current = new Date(start).getTime();
  return {
    now: () => new Date(current),
    set: (next) => {
      current = new Date(next).getTime();
    },
    advance: (ms) => {
      current += ms;
    },
  };
}

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;
