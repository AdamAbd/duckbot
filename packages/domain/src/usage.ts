import { z } from "zod";
import { ModelVendor } from "./brain";
import { Id, Timestamp } from "./ids";
import { addDays, toLocal } from "./time";
import { CodingAgent } from "./vendor-policy";

/**
 * Usage (ADR 0009) has two strictly separate parts. No money amounts anywhere.
 * 1. `bots`: Duck Bot BYOK data (tokens, Runs per Bot).
 * 2. `codingAgents`: official vendor session limits captured on a Desktop.
 */

/** What answered a Run: a BYOK Model vendor, or a Coding Agent in a direct chat (ADR 0012). */
export const UsageVendor = z.union([ModelVendor, CodingAgent]);
export type UsageVendor = z.infer<typeof UsageVendor>;

export const BotUsage = z.object({
  botId: Id,
  /** A Coding Agent row counts Runs of a direct chat only. It never holds the limits of the vendor. */
  vendor: UsageVendor,
  /** Local calendar day `YYYY-MM-DD`. */
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  inputTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  /** Only for an earlier app: an answer to an Approval counts again here. Use `BotRuns`. */
  runs: z.number().int().min(0),
});
export type BotUsage = z.infer<typeof BotUsage>;

/** Runs of one Bot on one local day, from its saved Runs. A Run counts one time, on the day of its start. */
export const BotRuns = BotUsage.pick({ botId: true, day: true, runs: true });
export type BotRuns = z.infer<typeof BotRuns>;

/** The last `count` local days, today last. A day of 23 or 25 hours is also one day. */
export function usageDays(now: number, count: number, timeZone: string): string[] {
  const today = toLocal(now, timeZone);
  return Array.from({ length: count }, (_, i) => {
    const d = addDays(today, i + 1 - count);
    return `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
  });
}

/** Numeric percentages and reset times only. Never tokens, never account identifiers. */
export const CodingAgentUsageSnapshot = z.object({
  desktopId: Id,
  agent: CodingAgent,
  fiveHourPercent: z.number().min(0).max(100).nullable(),
  sevenDayPercent: z.number().min(0).max(100).nullable(),
  fiveHourResetsAt: Timestamp.nullable(),
  sevenDayResetsAt: Timestamp.nullable(),
  /** Always shown as `checked hh:mm`. */
  checkedAt: Timestamp,
});
export type CodingAgentUsageSnapshot = z.infer<typeof CodingAgentUsageSnapshot>;

export const UsageSummary = z.object({
  bots: z.array(BotUsage),
  codingAgents: z.array(CodingAgentUsageSnapshot),
});
export type UsageSummary = z.infer<typeof UsageSummary>;

export const DEFAULT_USAGE_WARNING_PERCENT = 80;

/** True when a snapshot crosses the `Warn me at <n>%` threshold (posts a `usage-warning` Desk card). */
export function crossesUsageWarning(
  snapshot: Pick<CodingAgentUsageSnapshot, "fiveHourPercent" | "sevenDayPercent">,
  thresholdPercent = DEFAULT_USAGE_WARNING_PERCENT,
): boolean {
  return [snapshot.fiveHourPercent, snapshot.sevenDayPercent].some((p) => p !== null && p >= thresholdPercent);
}

const HOUR_MS = 3_600_000;
/** Length of each limit of a Coding Agent. */
export const LIMIT_WINDOW_MS = { fiveHour: 5 * HOUR_MS, weekly: 7 * 24 * HOUR_MS } as const;

/** A limit that just started has too little data for a pace: 15 minutes of 5 hours, 8 hours of a week. */
const MIN_PACE_PART = 0.05;

export type LimitState =
  /** The limit started again after the last check. Duck Bot has no number for it. */
  | { kind: "reset" }
  | {
      kind: "left";
      /** Percent left, 0 to 100. */
      left: number;
      /** `null`: the Desktop sent no usable reset time. */
      resetsAt: number | null;
      /** Percent of the time left at the check: an even pace has the same percent left. */
      evenLeft: number | null;
      /** At the current pace, the limit reaches 0% at this time, before its reset. */
      runsOutAt: number | null;
      /** After this time the number is too old to show. */
      validUntil: number;
    };

/**
 * What is left of one limit (ADR 0009). The vendors send the percent used. The pace compares two
 * numbers of the same moment, the check, so it does not change while the page waits for a new one.
 * All times are instants: a daylight-saving change does not move them.
 */
export function limitState(
  limit: { usedPercent: number; resetsAt: string | null; checkedAt: string; windowMs: number },
  now: number,
): LimitState {
  const { windowMs } = limit;
  const checkedAt = Date.parse(limit.checkedAt);
  const sent = limit.resetsAt === null ? Number.NaN : Date.parse(limit.resetsAt);
  // A time that is too far from the check is not the reset of this limit.
  const slack = windowMs * MIN_PACE_PART;
  const resetsAt = sent > checkedAt - windowMs && sent <= checkedAt + windowMs + slack ? sent : null;
  // Without a reset time, the limit starts again at the latest one full length after the check.
  const validUntil = resetsAt ?? checkedAt + windowMs;
  if (now >= validUntil) return { kind: "reset" };

  // A part of a percent stays visible: `0% left` is only for a limit that the User reached.
  const used = Math.floor(Math.min(100, Math.max(0, limit.usedPercent)));
  const state = { kind: "left", left: 100 - used, resetsAt, evenLeft: null, runsOutAt: null, validUntil } as const;
  if (resetsAt === null) return state;
  const elapsed = Math.max(0, checkedAt - (resetsAt - windowMs));
  const evenLeft = 100 - (elapsed / windowMs) * 100;
  if (used === 0 || used === 100 || elapsed < windowMs * MIN_PACE_PART) return { ...state, evenLeft };
  const runsOutAt = checkedAt + (elapsed * (100 - used)) / used;
  return { ...state, evenLeft, runsOutAt: runsOutAt < resetsAt ? runsOutAt : null };
}

/**
 * Settings `Usage` view (ADR 0009). Part 1 comes from Duck Bot call records only. Part 2 comes
 * only from official Desktop interfaces through the Bridge (M3): until a Desktop sends a
 * snapshot, `status` is `unavailable` and the UI shows the unavailable state.
 */
export const UsageView = z.object({
  bots: z.object({
    /** The local days of the period, today last. */
    days: z.array(z.string()),
    rows: z.array(BotUsage),
    /** Every Surface counts Runs from here. An earlier server does not send them. */
    runs: z.array(BotRuns).default([]),
  }),
  codingAgents: z.object({
    source: z.literal("desktop-statusline"),
    status: z.enum(["unavailable", "ok"]),
    snapshots: z.array(CodingAgentUsageSnapshot),
    /** The paired Desktops. An earlier server does not send them. */
    desktops: z.array(z.object({ id: Id, name: z.string() })).default([]),
  }),
});
export type UsageView = z.infer<typeof UsageView>;
