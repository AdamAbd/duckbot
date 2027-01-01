import { DESKTOP_CHECK_MS } from "@duckbot/domain";

/**
 * The Desktop apps that ask for Desk, by session, and the tests that they must show. A Desktop has no push address.
 * The `UserHub` saves it: between two questions of a Desktop, its memory goes away.
 */
export type OpenDesktops = Record<string, { seenAt: number; tests: Array<{ id: string; until: number }> }>;

/** After this time without a question, the app is not open. */
const OPEN_MS = 1.5 * DESKTOP_CHECK_MS;
/** A test that a Desktop did not get in this time does not come later. */
const TEST_MS = 120_000;
/** A question so soon after the last one saves nothing. */
const SAME_MS = 10_000;

/** One question of a Desktop. `next` is null if there is nothing to save. */
export function askedByDesktop(saved: OpenDesktops, session: string, now: number, live = false) {
  const known = saved[session];
  const tests = known?.tests.filter((t) => t.until > now) ?? [];
  if (live && !known) return { tests: [], next: null };
  const seenAt = live ? 0 : now;
  const same = known && (live ? !known.seenAt : now - known.seenAt < SAME_MS) && tests.length === known.tests.length;
  const others = Object.entries(saved).filter(
    ([id, d]) => id !== session && (now - d.seenAt < OPEN_MS + TEST_MS || d.tests.some((t) => t.until > now)),
  );
  return {
    tests: tests.map((t) => t.id),
    next: same ? null : { ...Object.fromEntries(others), [session]: { seenAt, tests } },
  };
}

/** Gives a test to each of these Desktops that is open. `count` is their number. */
export function testForDesktops(
  saved: OpenDesktops,
  sessions: ReadonlyArray<string | null>,
  id: string,
  now: number,
  live: string[] = [],
) {
  const open = sessions.filter(
    (s) => s !== null && (live.includes(s) || now - (saved[s]?.seenAt ?? 0) <= OPEN_MS),
  ) as string[];
  const next = { ...saved };
  for (const s of open)
    next[s] = { seenAt: saved[s]?.seenAt ?? 0, tests: [...(saved[s]?.tests ?? []), { id, until: now + TEST_MS }] };
  return { count: open.length, next };
}
