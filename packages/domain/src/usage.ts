import { z } from "zod";
import { ModelVendor } from "./brain";
import { Id, Timestamp } from "./ids";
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
  runs: z.number().int().min(0),
});
export type BotUsage = z.infer<typeof BotUsage>;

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

/** `checked hh:mm` label in the User timezone. */
export function checkedLabel(checkedAt: Date, timeZone: string): string {
  const t = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
    checkedAt,
  );
  return `checked ${t}`;
}

/**
 * Settings `Usage` view (ADR 0009). Part 1 comes from Duck Bot call records only. Part 2 comes
 * only from official Desktop interfaces through the Bridge (M3): until a Desktop sends a
 * snapshot, `status` is `unavailable` and the UI shows the unavailable state.
 */
export const UsageView = z.object({
  bots: z.object({
    days: z.array(z.string()),
    rows: z.array(BotUsage),
  }),
  codingAgents: z.object({
    source: z.literal("desktop-statusline"),
    status: z.enum(["unavailable", "ok"]),
    snapshots: z.array(CodingAgentUsageSnapshot),
  }),
});
export type UsageView = z.infer<typeof UsageView>;
