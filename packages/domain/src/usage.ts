import { z } from "zod";
import { ModelVendor } from "./brain";
import { CustomProviderId } from "./custom-provider";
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
  /** The custom provider. An older app counts it as `openai-compatible`. */
  provider: CustomProviderId.optional().catch(undefined),
  /** Local calendar day `YYYY-MM-DD`. */
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  inputTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  /** Only for an earlier app: an answer to an Approval counts again here. Use `BotRuns`. */
  runs: z.number().int().min(0),
});
export type BotUsage = z.infer<typeof BotUsage>;

/** Runs of one Bot on one local day, from its saved Runs. A Run counts one time, on the day of its start. */
export const BotRuns = BotUsage.pick({ botId: true, day: true, runs: true }).extend({
  /** Current daily Run Limit. Earlier servers omit it. */
  runsPerDay: z.number().int().nonnegative().optional(),
});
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

/** Percent left at which a limit posts a `usage-warning` Desk card. */
export const WARNING_LEVELS = [10, 20, 30, 50] as const;
export const DEFAULT_WARNING_LEVEL = 20;
/** `null` is `Off`. */
export const WarningLevel = z.literal(WARNING_LEVELS).nullable();
export type WarningLevel = z.infer<typeof WarningLevel>;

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

export type LimitName = keyof typeof LIMIT_WINDOW_MS;

/** One warning that the User got. Duck Bot keeps it until the limit resets. */
export interface LimitWarning {
  agent: CodingAgent;
  limit: LimitName;
  desktopId: string;
  usedPercent: number;
  checkedAt: number;
  /** `null`: the Desktop sent no usable reset time. */
  resetsAt: number | null;
  until: number;
}
type LimitCheck = Pick<LimitWarning, "usedPercent" | "checkedAt" | "resetsAt">;

/** Two computers can send the same reset with a small difference. */
const SAME_RESET_MS = 5 * 60_000;

/**
 * Is this check about the limit of the warning? Duck Bot gets no account identifier (ADR 0009). Two
 * computers with the same account send the same reset time. Without that time, the used percent
 * decides: it only grows until the reset, so a lower number later is a new start or another account.
 */
function isSameLimit(warning: LimitWarning, check: LimitCheck): boolean {
  if (warning.resetsAt !== null && check.resetsAt !== null)
    return Math.abs(warning.resetsAt - check.resetsAt) <= SAME_RESET_MS;
  return check.checkedAt <= warning.checkedAt || check.usedPercent >= warning.usedPercent;
}

/**
 * The warnings to post for one check: one for each limit at or below its level, until that limit
 * resets. It compares the same percent left that the page shows. `warnings` is the list to keep.
 */
export function limitWarnings(
  snapshot: CodingAgentUsageSnapshot,
  levels: Record<LimitName, WarningLevel>,
  given: readonly LimitWarning[],
  now: number,
): { warnings: LimitWarning[]; due: Array<{ limit: LimitName; left: number }> } {
  const { agent, desktopId } = snapshot;
  const checkedAt = Date.parse(snapshot.checkedAt);
  let warnings = given.filter((w) => w.until > now);
  const due: Array<{ limit: LimitName; left: number }> = [];
  const limits = [
    ["fiveHour", snapshot.fiveHourPercent, snapshot.fiveHourResetsAt],
    ["weekly", snapshot.sevenDayPercent, snapshot.sevenDayResetsAt],
  ] as const;
  for (const [limit, usedPercent, resetsAt] of limits) {
    if (usedPercent === null) continue;
    const windowMs = LIMIT_WINDOW_MS[limit];
    const state = limitState({ usedPercent, resetsAt, checkedAt: snapshot.checkedAt, windowMs }, now);
    if (state.kind === "reset") continue;
    const check: LimitCheck = { usedPercent: 100 - state.left, checkedAt, resetsAt: state.resetsAt };
    const isAbout = (w: LimitWarning) => w.agent === agent && w.limit === limit;
    // Without a reset time, only the computer of the warning can show that its limit started again.
    warnings = warnings.filter(
      (w) =>
        !isAbout(w) ||
        w.desktopId !== desktopId ||
        (w.resetsAt !== null && check.resetsAt !== null) ||
        isSameLimit(w, check),
    );
    const level = levels[limit];
    if (level === null || state.left > level) continue;
    if (warnings.some((w) => isAbout(w) && isSameLimit(w, check))) continue;
    warnings.push({ agent, limit, desktopId, ...check, until: state.validUntil + SAME_RESET_MS });
    due.push({ limit, left: state.left });
  }
  return { warnings, due };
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
