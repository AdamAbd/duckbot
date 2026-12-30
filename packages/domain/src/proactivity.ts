import { z } from "zod";
import { HOUR_MS, type Clock } from "./clock";
import { Id, TimeZone, Timestamp } from "./ids";
import { ScheduleExpression, fireTimesBetween, nextFireTime } from "./schedule";
import { fromLocal, localDayKey, parseHhMm, toLocal, addDays } from "./time";
import { CodingAgent } from "./vendor-policy";
import { publicHttpsAddress } from "./web-address";

// ---------------------------------------------------------------------------------------------
// Routine
// ---------------------------------------------------------------------------------------------

export const MAX_ROUTINES_PER_BOT = 20;

export const CatchUp = z.enum(["run-once", "skip"]);
export type CatchUp = z.infer<typeof CatchUp>;

/** Where a Routine Run executes. `cloud` = inside `BotAgent` DO (Model + Apps only). */
export const ExecutionTarget = z.enum(["cloud", "desktop", "computer"]);
export type ExecutionTarget = z.infer<typeof ExecutionTarget>;

export const WatchBeforeWake = z.object({
  kind: z.enum(["url-hash", "app-state-hash"]),
  target: z.string().min(1),
  lastHash: z.string().nullable().default(null),
});
export type WatchBeforeWake = z.infer<typeof WatchBeforeWake>;

export const Routine = z.object({
  id: Id,
  botId: Id,
  title: z.string().min(1).max(120),
  /** Instruction for the work turn. */
  prompt: z.string().min(1).max(4000),
  schedule: ScheduleExpression,
  timezone: TimeZone,
  catchUp: CatchUp.default("run-once"),
  execution: ExecutionTarget.default("cloud"),
  /** Scheduled Coding Agent (M3): the vendor policy in KV is checked before every Run. */
  codingAgent: CodingAgent.nullable().default(null),
  status: z.enum(["active", "paused"]).default("active"),
  watch: WatchBeforeWake.nullable().default(null),
  /** M6: Channel id that gets each result as a new Thread (Desk still gets the result). */
  targetChannelId: Id.nullable().default(null),
  nextRunAt: Timestamp.nullable(),
  lastRunAt: Timestamp.nullable().default(null),
  createdAt: Timestamp,
});
export type Routine = z.infer<typeof Routine>;

/** Next absolute Run time for a Routine. Recompute after each Run and on timezone change. */
export function nextRoutineRun(routine: Pick<Routine, "schedule" | "timezone" | "status">, after: Date): Date | null {
  if (routine.status === "paused") return null;
  return nextFireTime(routine.schedule, routine.timezone, after);
}

// ---------------------------------------------------------------------------------------------
// Dreaming (system Routine, 03:00 local by default)
// ---------------------------------------------------------------------------------------------

export const DEFAULT_DREAMING_TIME = "03:00";

export function nextDreamingRun(timeZone: string, after: Date, time = DEFAULT_DREAMING_TIME): Date {
  const minutes = parseHhMm(time);
  const expr = `${minutes % 60} ${Math.floor(minutes / 60)} * * *`;
  return nextFireTime(expr, timeZone, after)!;
}

// ---------------------------------------------------------------------------------------------
// Trigger
// ---------------------------------------------------------------------------------------------

export const TriggerSource = z.enum(["composio", "email", "channel"]);
export type TriggerSource = z.infer<typeof TriggerSource>;

export const Trigger = z.object({
  id: Id,
  botId: Id,
  source: TriggerSource,
  /** App or Channel identifier, for example `gmail`. */
  app: z.string().min(1),
  /** Vendor event name, for example `GMAIL_NEW_GMAIL_MESSAGE`, or `new-thread`. */
  event: z.string().min(1),
  prompt: z.string().min(1).max(4000),
  status: z.enum(["active", "paused"]).default("active"),
  debounceMs: z.number().int().min(0).default(60_000),
  /** Plain words shown in `/routines` (E8). */
  title: z.string().max(120).default(""),
  /** The App Account that it belongs to. Null: not known, so no event wakes it. */
  accountId: z.string().nullable().default(null),
  createdAt: Timestamp,
});
export type Trigger = z.infer<typeof Trigger>;

/** Debounce per source: drop a Trigger event that arrives inside the window after the last one. */
export function shouldFireTrigger(lastFiredAt: Date | null, now: Date, debounceMs: number): boolean {
  return lastFiredAt === null || now.getTime() - lastFiredAt.getTime() >= debounceMs;
}

// ---------------------------------------------------------------------------------------------
// Heartbeat
// ---------------------------------------------------------------------------------------------

/** Fixed interval; the User cannot change it. */
export const HEARTBEAT_INTERVAL_MS = 4 * HOUR_MS;

export const QuietHours = z.object({
  start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  /** `false`: off. The times stay for the next time. */
  enabled: z.boolean().optional(),
});
export type QuietHours = z.infer<typeof QuietHours>;

export const DEFAULT_QUIET_HOURS: QuietHours = { start: "22:00", end: "07:00" };

export const HeartbeatSettings = z.object({
  enabled: z.boolean().default(true),
  quietHours: QuietHours.default(DEFAULT_QUIET_HOURS),
});
export type HeartbeatSettings = z.infer<typeof HeartbeatSettings>;

export function isInQuietHours(instant: Date, timeZone: string, quiet: QuietHours): boolean {
  if (quiet.enabled === false) return false;
  const l = toLocal(instant, timeZone);
  const m = l.hour * 60 + l.minute;
  const start = parseHhMm(quiet.start);
  const end = parseHhMm(quiet.end);
  if (start === end) return false;
  return start < end ? m >= start && m < end : m >= start || m < end;
}

/** First local `quiet.end` wall time strictly after `instant`. */
function quietEndAfter(instant: Date, timeZone: string, quiet: QuietHours): Date {
  const end = parseHhMm(quiet.end);
  const local = toLocal(instant, timeZone);
  for (let i = 0; i <= 2; i += 1) {
    const d = addDays(local, i);
    const t = fromLocal({ ...d, hour: Math.floor(end / 60), minute: end % 60 }, timeZone);
    if (t.getTime() > instant.getTime()) return t;
  }
  throw new Error("unreachable");
}

/**
 * Next Heartbeat: 4 hours after the last one (or now), moved to the end of quiet hours if it
 * lands inside them. Returns `null` when Heartbeat is off.
 */
export function nextHeartbeat(
  settings: HeartbeatSettings,
  timeZone: string,
  clock: Clock,
  lastHeartbeatAt: Date | null = null,
): Date | null {
  if (!settings.enabled) return null;
  const now = clock.now();
  const base = lastHeartbeatAt ?? now;
  let candidate = new Date(Math.max(base.getTime() + HEARTBEAT_INTERVAL_MS, now.getTime()));
  if (isInQuietHours(candidate, timeZone, settings.quietHours)) {
    candidate = quietEndAfter(candidate, timeZone, settings.quietHours);
  }
  return candidate;
}

// ---------------------------------------------------------------------------------------------
// Run, Run Limit, Missed Run
// ---------------------------------------------------------------------------------------------

/**
 * Where a Run comes from. Phase 2 adds `delegation` (work handed over by another Bot), `group`
 * (a reply in a Group) and `channel` (a Channel Trigger or a reply in a Channel Thread). M8 adds
 * `email` (an inbound email from an allowed sender).
 */
export const RunOrigin = z.enum([
  "user",
  "routine",
  "trigger",
  "heartbeat",
  "dreaming",
  "delegation",
  "group",
  "channel",
  "email",
]);
export type RunOrigin = z.infer<typeof RunOrigin>;

export const RunStatus = z.enum(["queued", "running", "waiting", "done", "failed", "stopped", "missed"]);
export type RunStatus = z.infer<typeof RunStatus>;

export const Run = z.object({
  id: Id,
  botId: Id,
  origin: RunOrigin,
  routineId: Id.nullable().default(null),
  triggerId: Id.nullable().default(null),
  status: RunStatus,
  execution: ExecutionTarget.default("cloud"),
  startedAt: Timestamp,
  endedAt: Timestamp.nullable().default(null),
  /** Number of failed steps, shown as the deterministic Worked Trace error badge. */
  failedSteps: z.number().int().min(0).default(0),
});
export type Run = z.infer<typeof Run>;

export const RunLimit = z.object({
  runsPerDay: z.number().int().min(1).max(1000).default(50),
  codingAgentMinutes: z.number().int().min(1).max(240).default(30),
});
export type RunLimit = z.infer<typeof RunLimit>;

export const DEFAULT_RUN_LIMIT: RunLimit = { runsPerDay: 50, codingAgentMinutes: 30 };

/** Runs counted on the local calendar day of the User (cloudflare.md "Routines and Timezones" §4). */
export function runsOnLocalDay(
  runs: ReadonlyArray<{ startedAt: string; origin: RunOrigin }>,
  now: Date,
  timeZone: string,
): number {
  const today = localDayKey(now, timeZone);
  // User chat turns are not Runs; only Routine, Trigger, Heartbeat, and Dreaming count.
  return runs.filter((r) => r.origin !== "user" && localDayKey(new Date(r.startedAt), timeZone) === today).length;
}

export function canStartRun(runsToday: number, limit: RunLimit): boolean {
  return runsToday < limit.runsPerDay;
}

export const MissedRun = z.object({
  id: Id,
  botId: Id,
  routineId: Id,
  scheduledFor: Timestamp,
  reason: z.enum(["no-executor", "desktop-offline", "computer-unavailable", "run-limit", "vendor-blocked"]),
  resolution: z.enum(["pending", "caught-up", "skipped"]).default("pending"),
  createdAt: Timestamp,
});
export type MissedRun = z.infer<typeof MissedRun>;

/**
 * Answer to `Run now`. Only `started` means that a Run started. Every other value is a stable
 * refusal code: the Surface turns it into text.
 */
export const RunNowStatus = z.enum([
  "started",
  "paused",
  "already-running",
  "run-limit",
  "desktop-offline",
  "computer-unavailable",
  "no-executor",
]);
export type RunNowStatus = z.infer<typeof RunNowStatus>;

/** A Catch-up runs only inside this window after the scheduled time (no mass backfill). */
export const CATCH_UP_WINDOW_MS = 12 * HOUR_MS;

/**
 * When an executor returns: decide what to do with pending Missed Runs of one Routine.
 * Returns at most one Missed Run to catch up (the newest in the window); others are skipped.
 */
export function planCatchUp(
  catchUp: CatchUp,
  missed: ReadonlyArray<Pick<MissedRun, "id" | "scheduledFor">>,
  now: Date,
): { runId: string | null; skipIds: string[] } {
  const sorted = [...missed].sort((a, b) => b.scheduledFor.localeCompare(a.scheduledFor));
  const newest = sorted[0];
  if (catchUp === "skip" || !newest || now.getTime() - new Date(newest.scheduledFor).getTime() > CATCH_UP_WINDOW_MS) {
    return { runId: null, skipIds: sorted.map((m) => m.id) };
  }
  return { runId: newest.id, skipIds: sorted.slice(1).map((m) => m.id) };
}

// ---------------------------------------------------------------------------------------------
// M2 API shapes: Routines (chat-only), Triggers, Runs, agenda, budgets
// ---------------------------------------------------------------------------------------------

const DOW_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Plain words for a schedule (`Every weekday`, `Every Thursday`, `Every day`). Never cron text. */
export function describeSchedule(expression: string): string {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) return "Custom schedule";
  const [, hour, dom, month, dow] = fields as [string, string, string, string, string];
  if (hour === "*" && dom === "*" && month === "*" && dow === "*") return "Every hour";
  if (dom === "*" && month === "*") {
    if (dow === "*") return "Every day";
    if (dow === "1-5") return "Every weekday";
    if (dow === "0,6" || dow === "6,0") return "Every weekend";
    if (/^[0-7]$/.test(dow)) return `Every ${DOW_NAMES[Number(dow) % 7]}`;
    return "Some days each week";
  }
  if (month === "*" && /^\d+$/.test(dom) && dow === "*") return `Every month on day ${dom}`;
  return "Custom schedule";
}

/** Address of Watch-before-wake. The server requests it, so it must be public. */
export const WatchUrl = z
  .url()
  .max(2000)
  .refine((v) => publicHttpsAddress(v) !== null, { error: "Use a public https:// address with a host name" });

/** Tools that change a Routine. The User must see all values before an answer (harness.md §4). */
const ROUTINE_CHANGE_TOOLS: ReadonlySet<string> = new Set([
  "create_routine",
  "update_routine",
  "pause_routine",
  "resume_routine",
  "delete_routine",
]);

export function isRoutineChange(toolName: string | undefined): boolean {
  return toolName !== undefined && ROUTINE_CHANGE_TOOLS.has(toolName);
}

/** Tools that change a Trigger. They follow the rule for Routines (harness.md §4). */
const TRIGGER_CHANGE_TOOLS = ["create_trigger", "pause_trigger", "resume_trigger"] as const;
export type TriggerChangeTool = (typeof TRIGGER_CHANGE_TOOLS)[number];

export function isTriggerChange(toolName: string | undefined): toolName is TriggerChangeTool {
  return TRIGGER_CHANGE_TOOLS.some((name) => name === toolName);
}

/** Tool that runs an App tool. It waits for the User only when another call of the same answer does. */
export const APP_TOOL = "use_app_tool";
/** Tool that runs an App tool after an Approval. The real tool and its values are inside the input. */
export const APP_APPROVAL_TOOL = "use_app_tool_with_approval";
/** The question `Which account?`. It is an Approval that needs one of its App Accounts as the answer. */
export const CHOOSE_ACCOUNT_TOOL = "choose_app_account";
/** Tool that runs a tool of a custom MCP server. The real tool and its values are inside the input. */
export const MCP_RUN_TOOL = "use_mcp_tool";
export const SEND_EMAIL_TOOL = "send_email";
export const TERMINAL_TOOL = "terminal";
export const SKILL_SCRIPT_TOOL = "run_skill_script";

/** The User must read the values on the card first: no `Approve` in a notification, the dock, or a short card. */
export function mustReadApproval(toolName: string | undefined): boolean {
  return (
    isRoutineChange(toolName) ||
    isTriggerChange(toolName) ||
    toolName === "coding_agent" ||
    toolName === SEND_EMAIL_TOOL ||
    toolName === CHOOSE_ACCOUNT_TOOL
  );
}

/** Saved values of a Routine that an Approval shows. */
export const RoutineSnapshot = z.object({
  title: z.string(),
  prompt: z.string(),
  schedule: z.string(),
  timezone: z.string(),
  execution: ExecutionTarget,
  status: z.enum(["active", "paused"]),
  watchUrl: z.string().nullable(),
});
export type RoutineSnapshot = z.infer<typeof RoutineSnapshot>;

/** One time on the Routine card in chat. The note comes from the Bot. */
export const RoutineTime = z.object({
  schedule: ScheduleExpression,
  timezone: TimeZone,
  note: z.string().trim().max(80).optional(),
});
export type RoutineTime = z.infer<typeof RoutineTime>;

export const MAX_ROUTINE_CHOICES = 3;

/**
 * What the Routine card in chat shows. The server makes it and saves only these values. Only a
 * request from chat has `choices`: a background Run gets a normal Approval in Desk.
 */
export const RoutineCard = z.object({
  title: z.string().trim().min(1).max(120),
  prompt: z.string().trim().min(1).max(4000),
  /** The selected time. Before the answer, the proposal of the Bot. */
  schedule: ScheduleExpression,
  timezone: TimeZone,
  execution: ExecutionTarget,
  watchUrl: WatchUrl.optional(),
  choices: z.array(RoutineTime).min(1).max(MAX_ROUTINE_CHOICES),
});
export type RoutineCard = z.infer<typeof RoutineCard>;

/** The Routine card of an Approval, or null when the Approval is not a new Routine from chat. */
export function routineCard(approval: { toolName: string; input: unknown }): RoutineCard | null {
  if (approval.toolName !== "create_routine") return null;
  return RoutineCard.safeParse(approval.input).data ?? null;
}

/** One card makes one Routine: its id comes from the Approval, so a second answer finds the first Routine. */
export function routineIdOfApproval(approvalId: string): string {
  return `rtn_${approvalId.replace(/^apr_/, "")}`;
}

/** Position of the selected time of a card. */
export function selectedRoutineTime(card: Pick<RoutineCard, "schedule" | "timezone" | "choices">): number {
  return Math.max(
    0,
    card.choices.findIndex((c) => c.schedule === card.schedule && c.timezone === card.timezone),
  );
}

/**
 * Times for the Routine card: the proposal first, then the other times of the Bot. Without other
 * times, the same days one hour earlier and later. The same input always gives the same list, and
 * the list does not change when the User selects one of its times.
 */
export function routineChoices(
  proposal: RoutineTime,
  offered: ReadonlyArray<Omit<RoutineTime, "timezone"> & { timezone?: string | undefined }> = [],
): RoutineTime[] {
  const times = offered.map((o) => ({ ...o, timezone: o.timezone ?? proposal.timezone }));
  const same = (a: RoutineTime, b: RoutineTime) => a.schedule === b.schedule && a.timezone === b.timezone;
  if (!times.some((t) => same(t, proposal))) times.unshift(proposal);
  const unique = times.filter((t, i) => times.findIndex((x) => same(x, t)) === i).slice(0, MAX_ROUTINE_CHOICES);
  if (unique.length > 1) return unique;
  const [minute, hour = "", ...days] = proposal.schedule.trim().split(/\s+/);
  if (!/^\d+$/.test(hour)) return unique;
  const near = [-1, 1, 2, -2].map((step) => Number(hour) + step).filter((h) => h >= 0 && h <= 23);
  return [
    ...unique,
    ...near.slice(0, MAX_ROUTINE_CHOICES - 1).map((h) => ({
      schedule: [minute, h, ...days].join(" "),
      timezone: proposal.timezone,
    })),
  ];
}

export const CreateRoutineInput = z.object({
  title: z.string().trim().min(1).max(120),
  prompt: z.string().trim().min(1).max(4000),
  schedule: ScheduleExpression,
  /** Defaults to the User timezone. */
  timezone: TimeZone.optional(),
  catchUp: CatchUp.optional(),
  /** Watch-before-wake: only wake the Model when this URL changes. */
  watchUrl: WatchUrl.optional(),
  /** Where the Run executes (M3). Default `cloud`. */
  execution: ExecutionTarget.optional(),

  /** M6: post each result to this Channel (slug, without `#`) as a new Thread. */
  channel: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9-]{0,62}$/)
    .optional(),
});
export type CreateRoutineInput = z.infer<typeof CreateRoutineInput>;

export const UpdateRoutineInput = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  prompt: z.string().trim().min(1).max(4000).optional(),
  schedule: ScheduleExpression.optional(),
  timezone: TimeZone.optional(),
  catchUp: CatchUp.optional(),
  status: z.enum(["active", "paused"]).optional(),
  watchUrl: WatchUrl.nullable().optional(),
  execution: ExecutionTarget.optional(),

  /** M6: Channel slug for results; null stops posting to a Channel. */
  channel: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9-]{0,62}$/)
    .nullable()
    .optional(),
});
export type UpdateRoutineInput = z.infer<typeof UpdateRoutineInput>;

/** A Routine as Surfaces show it (read-only: changes happen in chat). */
export const RoutineView = Routine.extend({
  reviewRequired: z.boolean().optional(),
  /** `Every weekday`. */
  cadence: z.string(),
});
export type RoutineView = z.infer<typeof RoutineView>;

export const TriggerView = Trigger.extend({ lastFiredAt: Timestamp.nullable() });
export type TriggerView = z.infer<typeof TriggerView>;

export const CreateTriggerInput = z.object({
  app: z.string().trim().min(1).max(64),
  event: z.string().trim().min(1).max(128),
  /** Plain words shown in `/routines`, for example `New email from Dana Lee`. */
  title: z.string().trim().min(1).max(120),
  prompt: z.string().trim().min(1).max(4000),
  debounceMs: z.number().int().min(0).max(86_400_000).optional(),
  /** ID of an App Account. Null: the App had no account when the Bot asked. */
  account: z.string().min(1).max(64).nullish(),
});
export type CreateTriggerInput = z.infer<typeof CreateTriggerInput>;

/** All values of a new Trigger that an Approval shows. An Approval from an older version has no `debounceMs` or `account`. */
export const NewTrigger = CreateTriggerInput.required();
export type NewTrigger = z.infer<typeof NewTrigger>;

/** Saved values of a Trigger that an Approval shows. */
export const TriggerSnapshot = NewTrigger.extend({ title: z.string(), status: z.enum(["active", "paused"]) });
export type TriggerSnapshot = z.infer<typeof TriggerSnapshot>;

/** A pause or a resume, with the values that the User saw. */
export const SeenTrigger = z.object({ triggerId: z.string().min(1), trigger: TriggerSnapshot });
export type SeenTrigger = z.infer<typeof SeenTrigger>;

/** Stored Run record (Routine, Trigger, Heartbeat, Dreaming). User chat turns are not Runs. */
export const RunRecord = z.object({
  id: Id,
  botId: Id,
  origin: RunOrigin,
  routineId: Id.nullable(),
  triggerId: Id.nullable(),
  status: RunStatus,
  execution: ExecutionTarget,
  localDay: z.string(),
  failedSteps: z.number().int().min(0),
  startedAt: Timestamp,
  endedAt: Timestamp.nullable(),
});
export type RunRecord = z.infer<typeof RunRecord>;

export const AgendaItemState = z.enum(["upcoming", "running", "done", "failed", "missed"]);

/** One row of the read-only week-strip agenda (E3, E8). */
export const AgendaItem = z.object({
  /** Stable key: `<routineId>@<at>` or the Run id. */
  key: z.string(),
  botId: Id,
  kind: z.enum(["routine", "trigger"]),
  refId: Id,
  title: z.string(),
  /** Planned time (Routine) or start time (Trigger Run). */
  at: Timestamp,
  state: AgendaItemState,
  /** Set with `failed` when the Run was stopped. A field, because older apps refuse a new `state`. */
  stopped: z.boolean().optional(),
  /** `Every weekday`, or `Trigger`. */
  cadence: z.string(),
  /** Set when a Run finished. */
  doneAt: Timestamp.nullable(),
  /** Watch-before-wake Routines say `Only wakes on changes`. */
  watches: z.boolean(),
});
export type AgendaItem = z.infer<typeof AgendaItem>;

export const RoutinesView = z.object({
  routines: z.array(RoutineView),
  triggers: z.array(TriggerView),
  agenda: z.array(AgendaItem),
});
export type RoutinesView = z.infer<typeof RoutinesView>;

export const RoutineDetail = z.object({
  routine: RoutineView,
  runs: z.array(RunRecord),
  missed: z.array(MissedRun),
});
export type RoutineDetail = z.infer<typeof RoutineDetail>;

/** The last Run of a Routine: the newest of its Runs and Missed Runs (a Missed Run has no Run record). */
export function lastRoutineRun(
  detail: Pick<RoutineDetail, "runs" | "missed">,
): { at: string; status: RunStatus } | null {
  const all = [
    ...detail.runs.map((r) => ({ at: r.startedAt, status: r.status })),
    ...detail.missed.map((m) => ({ at: m.scheduledFor, status: "missed" as const })),
  ];
  return all.reduce<(typeof all)[number] | null>((last, r) => (last && last.at >= r.at ? last : r), null);
}

/** Matching tolerance between a planned Routine time and the Run it started. */
const AGENDA_MATCH_MS = 30 * 60_000;

/**
 * Agenda of `[from, to)`: planned Routine times (paused Routines are hidden), matched to their
 * Runs, plus Trigger Runs on the day they ran. Sorted by time.
 */
export function buildAgenda(input: {
  botId: string;
  routines: ReadonlyArray<Pick<Routine, "id" | "title" | "schedule" | "timezone" | "status" | "watch">>;
  triggers: ReadonlyArray<Pick<Trigger, "id" | "app"> & { title?: string }>;
  runs: ReadonlyArray<
    Pick<RunRecord, "id" | "origin" | "routineId" | "triggerId" | "status" | "startedAt" | "endedAt">
  >;
  missed?: ReadonlyArray<Pick<MissedRun, "routineId" | "scheduledFor">>;
  from: Date;
  to: Date;
}): AgendaItem[] {
  const out: AgendaItem[] = [];
  const used = new Set<string>();
  for (const r of input.routines) {
    if (r.status === "paused") continue;
    const cadence = describeSchedule(r.schedule);
    for (const at of fireTimesBetween(r.schedule, r.timezone, input.from, input.to, 200)) {
      const run = input.runs.find(
        (x) =>
          !used.has(x.id) &&
          x.routineId === r.id &&
          Math.abs(new Date(x.startedAt).getTime() - at.getTime()) <= AGENDA_MATCH_MS,
      );
      if (run) used.add(run.id);
      const missed = input.missed?.some(
        (m) => m.routineId === r.id && Math.abs(new Date(m.scheduledFor).getTime() - at.getTime()) < 60_000,
      );
      const state: AgendaItem["state"] = run
        ? run.status === "done"
          ? "done"
          : run.status === "failed" || run.status === "stopped"
            ? "failed"
            : run.status === "missed"
              ? "missed"
              : "running"
        : missed
          ? "missed"
          : "upcoming";
      out.push({
        key: `${r.id}@${at.toISOString()}`,
        botId: input.botId,
        kind: "routine",
        refId: r.id,
        title: r.title,
        at: at.toISOString(),
        state,
        ...(run?.status === "stopped" ? { stopped: true } : {}),
        cadence,
        doneAt: run?.endedAt ?? null,
        watches: r.watch !== null,
      });
    }
  }
  for (const run of input.runs) {
    if (run.origin !== "trigger" || !run.triggerId) continue;
    const t = new Date(run.startedAt);
    if (t < input.from || t >= input.to) continue;
    const trigger = input.triggers.find((x) => x.id === run.triggerId);
    out.push({
      key: run.id,
      botId: input.botId,
      kind: "trigger",
      refId: run.triggerId,
      title: trigger?.title ?? trigger?.app ?? "Trigger",
      at: run.startedAt,
      state:
        run.status === "done" ? "done" : run.status === "failed" || run.status === "stopped" ? "failed" : "running",
      ...(run.status === "stopped" ? { stopped: true } : {}),
      cadence: "Trigger",
      doneAt: run.endedAt,
      watches: false,
    });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/** A usage warning shows at 80% of a limit (D12). Counts and time only, never money. */
export const USAGE_WARNING_RATIO = 0.8;

export function usageWarningDue(runsToday: number, limit: RunLimit): boolean {
  return runsToday >= Math.ceil(limit.runsPerDay * USAGE_WARNING_RATIO);
}

export const MissedRunAction = z.object({ action: z.enum(["run", "skip"]) });
export type MissedRunAction = z.infer<typeof MissedRunAction>;

/** Heartbeat and Watch answers that mean "nothing to report" end silently (no Desk item). */
export const NOTHING_TO_REPORT = "NOTHING_TO_REPORT";

export function isNothingToReport(text: string): boolean {
  const t = text.trim();
  return t === "" || t.toUpperCase().startsWith(NOTHING_TO_REPORT);
}

/** Stable key for `mark_reported` (lower case, collapsed spaces). */
export function reportedKey(item: string): string {
  return item.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 300);
}
