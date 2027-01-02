import { eventRunId } from "../surfaces/messaging";
import type { StartSurfaceRunResult } from "../team/surface";
import {
  appConnectionType,
  appName,
  buildAgenda,
  canStartRun,
  CreateRoutineInput,
  CreateTriggerInput,
  describeSchedule,
  isInQuietHours,
  isNothingToReport,
  localDayKey,
  MAX_ROUTINES_PER_BOT,
  NewTrigger,
  nextDreamingRun,
  nextHeartbeat,
  nextRoutineRun,
  planCatchUp,
  publicHttpsAddress,
  reportedKey,
  routineChoices,
  SeenTrigger,
  shouldFireTrigger,
  UpdateRoutineInput,
  usageWarningDue,
  type AgendaItem,
  DAY_MS,
  type BotSettings,
  type Clock,
  type ExecutionTarget,
  type MissedRun,
  type PutDeskItemInput,
  type RoutineCard,
  type RoutineDetail,
  type RoutineSnapshot,
  type RoutineView,
  type RunOrigin,
  type RunNowStatus,
  type RunRecord,
  type TriggerChangeTool,
  type TriggerEventInput,
  type TriggerSnapshot,
  type TriggerView,
  type WatchBeforeWake,
} from "@duckbot/domain";
import * as schema from "@duckbot/db/bot-agent";
import { and, desc, eq, gte, inArray, isNull, lt } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import { codedError } from "../hub/errors";
import { runDreaming, type DreamPlanner } from "../memory/dreaming";
import type { MemoryStore } from "../memory/memory-store";
import { errorFields, logEvent } from "../observability/log";
import type { BackgroundRunRequest, BackgroundRunResult } from "../seams";
import { executorAvailable } from "../seams";
import { readWatchPage, type ResolveHost } from "./watch-page";

/**
 * Proactivity component (harness.md §4): Routines (IANA timezone, DST-safe absolute alarms,
 * Watch-before-wake, chat-only changes), Triggers, Heartbeat (4 hours, quiet hours), Dreaming
 * schedule, daily Run budgets, Run records, Missed Runs + Catch-up, `mark_reported`, and the
 * Desk items these produce. Pure rules live in `@duckbot/domain`; this class owns state.
 *
 * Every time comes from the injected `Clock`, and alarms go through `SchedulerPort`, so tests
 * drive the whole component with a fake clock (AGENTS.md §4).
 */

type Db = DrizzleSqliteDODatabase<typeof schema>;
export type ScheduledCallback = "fireRoutine" | "heartbeat" | "dream";

export interface SchedulerPort {
  /** Schedule one absolute alarm. Returns its id. */
  schedule(at: Date, callback: ScheduledCallback, payload: Record<string, unknown>): Promise<string>;
  cancel(id: string): Promise<void>;
  exists(id: string): Promise<boolean>;
}

export type TriggerRoute = Pick<TriggerView, "app" | "event" | "accountId" | "status">;

export interface ProactivityPorts {
  db: Db;
  botId: string;
  botName: () => string;
  clock: Clock;
  scheduler: SchedulerPort;
  timezone: () => Promise<string>;
  settings: () => BotSettings;
  countRun?: (runId: string, startedAt: number, failed: boolean, origin: RunRecord["origin"], code?: string) => void;
  /** Start the work turn of a Run that the engine already recorded. */
  startTurn: (runId: string, request: BackgroundRunRequest) => void;
  /** UserHub Desk write. */
  putDesk: (input: PutDeskItemInput) => Promise<void>;
  setDeskState?: (type: PutDeskItemInput["type"], refId: string, state: "resolved" | "expired") => Promise<void>;
  memory: MemoryStore;
  dreamPlanner: () => Promise<DreamPlanner>;
  /** Profile Proposal card (ApprovalStore row + Desk). */
  queueProposal?: Parameters<typeof runDreaming>[0]["onProposal"];
  /** Archive old Activity Log days (R2). */
  archive?: (days: Record<string, unknown[]>) => Promise<void>;
  fetch?: typeof fetch;
  /** Watch-before-wake: DNS answer of a host (tests inject a fake). */
  resolveHost?: ResolveHost;
  /**
   * M3: pick the executor for a Desktop or Computer Routine. Returns the target to use (a
   * Desktop Routine may fall back to the Computer) or null (record a Missed Run). Without it,
   * the global `executorAvailable` probe decides and there is no fallback.
   */
  resolveExecution?: (target: "desktop" | "computer") => Promise<"desktop" | "computer" | null>;

  /** M6: Channel slug of this User to Channel id (D1), for Routine output targets. */
  resolveChannel?: (slug: string) => Promise<string | null>;
  /** M6: post a Routine result to a Channel as a new Thread by this Bot. */
  postToChannel?: (channelId: string, markdown: string) => Promise<void>;
  /** Connected and enabled App names for this Bot (used to build the Heartbeat prompt). */
  backgroundActive?: () => Promise<boolean>;
  heartbeatReady?: () => Promise<boolean>;
  connectedApps?: () => Promise<string[]>;
  /** Whether this Bot can use an App (toolkit slug) now: a new or resumed Trigger needs it. */
  appState?: (app: string) => Promise<"connected" | "off" | "not-connected">;
  invalidateTriggerRoutes?: () => Promise<string>;
  saveTriggerRoutes?: (version: string, rows: TriggerRoute[]) => Promise<void>;
  /** Can this Bot use this App Account now? An account that needs a sign-in counts. */
  isAccountOn?: (app: string, accountId: string) => Promise<boolean>;
  /** The work of this Run began. False for a Run row that a crash left alone. */
  hasTurn?: (runId: string) => boolean;
  /** The accounts of Triggers from before #235, by the ID of the Trigger. Null: not known. */
  accountsOfOldTriggers?: (
    triggers: Array<{ id: string; app: string; createdAt: number }>,
  ) => Promise<Record<string, string | null>>;
}

export function heartbeatPrompt(connectedApps: ReadonlyArray<string> = []): string {
  const apps = connectedApps.map((a) => a.trim()).filter(Boolean);
  const scope = apps.length > 0 ? `${apps.join(", ")}, and open Tasks` : "open Tasks and Memory";
  return `Heartbeat. Review the User's ${scope}. Act only when something needs it. If nothing needs action, answer exactly NOTHING_TO_REPORT.`;
}

const STATE = {
  inactive: "proactivity.inactive",
  heartbeat: "proactivity.heartbeat",
  dream: "proactivity.dream",
  reportedCleanup: "proactivity.reportedCleanupDay",
  usageWarned: "proactivity.usageWarnedDay",
  /** Each Trigger from before #235 got its account, or nobody knows it. */
  triggerAccounts: "proactivity.triggerAccounts",
} as const;

export class ProactivityLimitError extends Error {
  constructor(message: string) {
    super(`[conflict] ${message}`);
    this.name = "ProactivityLimitError";
  }
}

export interface RunNowResult {
  /** The Run that started or already works. Empty when nothing can run the Routine. */
  runId: string;
  status: RunNowStatus;
}

function noExecutorReason(execution: ExecutionTarget) {
  if (execution === "desktop") return "desktop-offline";
  return execution === "computer" ? "computer-unavailable" : "no-executor";
}

const DEFAULT_TRIGGER_DEBOUNCE_MS = 60_000;

const MISSED_HANDLED = "[conflict] This Missed Run is already handled";

/** `url` passed `WatchUrl`. The saved address is the normalized one that the Approval shows. */
const urlWatch = (url: string): WatchBeforeWake => ({
  kind: "url-hash",
  target: publicHttpsAddress(url)!,
  lastHash: null,
});

export class Proactivity {
  constructor(private readonly p: ProactivityPorts) {}

  private get db(): Db {
    return this.p.db;
  }

  private now(): Date {
    return this.p.clock.now();
  }

  private getState<T>(key: string): T | null {
    const row = this.db.select().from(schema.settings).where(eq(schema.settings.key, key)).get();
    return row ? (row.value as T) : null;
  }

  private setState(key: string, value: unknown): void {
    const updatedAt = this.now().getTime();
    this.db
      .insert(schema.settings)
      .values({ key, value, updatedAt })
      .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedAt } })
      .run();
  }

  private iso(ms: number | null): string | null {
    return ms === null ? null : new Date(ms).toISOString();
  }

  // ------------------------------------------------------------------ Runs

  private toRun(r: typeof schema.runs.$inferSelect): RunRecord {
    return {
      id: r.id,
      botId: this.p.botId,
      origin: r.origin,
      routineId: r.routineId,
      triggerId: r.triggerId,
      status: r.status,
      execution: r.execution,
      localDay: r.localDay,
      failedSteps: r.failedSteps,
      startedAt: new Date(r.startedAt).toISOString(),
      endedAt: this.iso(r.endedAt),
    };
  }

  runs(filter: { limit?: number; routineId?: string; sinceMs?: number } = {}): RunRecord[] {
    const where = and(
      filter.routineId ? eq(schema.runs.routineId, filter.routineId) : undefined,
      filter.sinceMs !== undefined ? gte(schema.runs.startedAt, filter.sinceMs) : undefined,
    );
    return this.db
      .select()
      .from(schema.runs)
      .where(where)
      .orderBy(desc(schema.runs.startedAt))
      .limit(Math.min(filter.limit ?? 100, 1000))
      .all()
      .map((r) => this.toRun(r));
  }

  runsToday(timezone: string): number {
    const today = localDayKey(this.now(), timezone);
    return this.db.select({ id: schema.runs.id }).from(schema.runs).where(eq(schema.runs.localDay, today)).all().length;
  }

  /**
   * Record and start one background Run if the daily Run budget allows it (counts, never money).
   * The work turn runs through `startTurn` (Dreaming runs inside the engine instead).
   */
  async startRun(request: BackgroundRunRequest & { execution?: ExecutionTarget }): Promise<BackgroundRunResult> {
    return this.startRunIn(await this.p.timezone(), request);
  }

  /** The body of `startRun`. It has no `await` before the Run row, so a check just before it stays true. */
  private async startRunIn(
    timezone: string,
    request: BackgroundRunRequest & { execution?: ExecutionTarget },
    /** Saved together with the Run row, before the first `await`. */
    onSaved?: () => void,
    stillAllowed?: () => Promise<boolean>,
  ): Promise<BackgroundRunResult> {
    const runId = request.runId ?? `run_${crypto.randomUUID()}`;
    const settings = this.p.settings();
    if (settings.paused) return { runId, status: "paused" };
    const today = localDayKey(this.now(), timezone);
    const count = this.runsToday(timezone);
    if (!canStartRun(count, settings.runLimit)) {
      logEvent("warn", "run.budget_exceeded", { botId: this.p.botId, origin: request.origin });
      return { runId, status: "run-limit" };
    }
    const startedAt = this.now().getTime();
    this.db
      .insert(schema.runs)
      .values({
        id: runId,
        origin: request.origin,
        routineId: request.routineId ?? null,
        triggerId: request.triggerId ?? null,
        status: "running",
        execution: request.execution ?? "cloud",
        localDay: today,
        failedSteps: 0,
        startedAt,
        endedAt: null,
      })
      .run();
    onSaved?.();
    this.p.countRun?.(runId, startedAt, false, request.origin);
    logEvent("info", "run.started", { botId: this.p.botId, runId, origin: request.origin });
    await this.maybeWarnUsage(count + 1, settings, today);
    // The User paused the Bot during the `await`: `pauseAll` did not see this Run, because it had no turn.
    if ((stillAllowed && !(await stillAllowed())) || this.p.settings().paused) {
      this.finishRun(runId, "stopped");
      return { runId, status: "paused" };
    }
    if (request.origin !== "dreaming") this.p.startTurn(runId, request);
    return { runId, status: "started" };
  }

  private async maybeWarnUsage(used: number, settings: BotSettings, day: string): Promise<void> {
    if (!usageWarningDue(used, settings.runLimit) || this.getState<string>(STATE.usageWarned) === day) return;
    this.setState(STATE.usageWarned, day);
    const name = this.p.botName();
    await this.p
      .putDesk({
        type: "usage-warning",
        botId: this.p.botId,
        refId: `usage_${this.p.botId}_${day}`,
        title: `${name} used ${used} of ${settings.runLimit.runsPerDay} Runs today`,
        body: `It stops at ${settings.runLimit.runsPerDay} Runs and starts again at midnight.`,
        state: "open",
        meta: { source: "Usage", checkedAt: this.now().toISOString() },
      })
      .catch((error: unknown) => logEvent("warn", "desk.put_failed", { botId: this.p.botId, ...errorFields(error) }));
  }

  /** Mark a Run row finished (the root Run of a turn chain). */
  finishRun(runId: string, status: "done" | "failed" | "stopped", failedSteps = 0, code?: string): RunRecord | null {
    const row = this.db.select().from(schema.runs).where(eq(schema.runs.id, runId)).get();
    if (!row) return null;
    this.db
      .update(schema.runs)
      .set({ status, endedAt: this.now().getTime(), failedSteps })
      .where(eq(schema.runs.id, runId))
      .run();
    if (status === "failed") this.p.countRun?.(runId, row.startedAt, true, row.origin, code);
    return this.toRun(this.db.select().from(schema.runs).where(eq(schema.runs.id, runId)).get()!);
  }

  setRunWaiting(runId: string): void {
    this.db.update(schema.runs).set({ status: "waiting" }).where(eq(schema.runs.id, runId)).run();
  }

  /** The User answered the Approval: the same Run works again. */
  setRunWorking(runId: string): void {
    this.db.update(schema.runs).set({ status: "running" }).where(eq(schema.runs.id, runId)).run();
  }

  /**
   * A background Run ended: write `Done while you were away` (Routine, Trigger, Heartbeat with
   * something to report) and one Activity Milestone. Nothing-to-report Heartbeats stay silent.
   */
  async onRunEnded(input: {
    runId: string;
    status: "done" | "failed" | "stopped";
    failedSteps?: number;
    code?: string | undefined;
    reply: string;
    threadId: string;
  }): Promise<void> {
    const run = this.finishRun(input.runId, input.status, input.failedSteps ?? 0, input.code);
    if (!run) return;
    // Surface Runs (delegation, Group, Channel) report to their Surface, not to Desk.
    if (run.origin === "delegation" || run.origin === "group" || run.origin === "channel") return;
    const timezone = await this.p.timezone();
    const silent = run.origin === "heartbeat" && input.status === "done" && isNothingToReport(input.reply);
    const routine = run.routineId ? this.routineRow(run.routineId) : undefined;
    const trigger = run.triggerId
      ? this.db.select().from(schema.triggers).where(eq(schema.triggers.id, run.triggerId)).get()
      : undefined;
    // M8: an inbound email Run reports like a Trigger (source `Email`).
    const isEmail = run.origin === "email";
    const source =
      run.origin === "routine"
        ? (routine?.title ?? "Routine")
        : run.origin === "trigger"
          ? trigger?.title || trigger?.app || "Trigger"
          : isEmail
            ? "Email"
            : "Heartbeat";
    const kindWord =
      run.origin === "trigger" ? "Trigger" : run.origin === "heartbeat" ? "Heartbeat" : isEmail ? "Email" : "Routine";
    const detail =
      input.status !== "done"
        ? `${kindWord} Run · didn't finish`
        : silent
          ? "Nothing to report"
          : `${kindWord} Run · sent to Desk`;
    this.p.memory.logActivity({
      kind: run.origin === "trigger" || isEmail ? "trigger" : run.origin === "heartbeat" ? "heartbeat" : "routine",
      ...(run.origin === "heartbeat" && (silent || input.status !== "done")
        ? { heartbeatOutcome: silent ? ("silent" as const) : ("failed" as const) }
        : {}),
      summary: source,
      detail,
      timezone,
    });
    if (silent || run.origin === "dreaming") return;
    const done = input.status === "done";
    let posted = false;
    if (done && routine?.targetChannelId && this.p.postToChannel && input.reply.trim()) {
      posted = await this.p.postToChannel(routine.targetChannelId, input.reply).then(
        () => true,
        (error: unknown) => {
          logEvent("warn", "routine.channel_post_failed", { botId: this.p.botId, ...errorFields(error) });
          return false;
        },
      );
    }
    const deskContent = done ? extractDeskTitleAndBody(input.reply) : { title: "", body: "" };
    await this.p.putDesk({
      type: "routine",
      botId: this.p.botId,
      refId: run.id,
      title: deskContent.title || source,
      body: done ? deskContent.body.slice(0, 600) : "The Run stopped before it finished.",
      state: "resolved",
      meta: { source, threadId: input.threadId },
      // The new Thread in the Channel notifies already: one result, one notification. A User who stopped the Run knows it.
      ...(posted || input.status === "stopped" ? { notify: false } : {}),
    });
  }

  // -------------------------------------------------------------- Routines

  private routineRow(id: string) {
    return this.db.select().from(schema.routines).where(eq(schema.routines.id, id)).get();
  }

  /** Older copies have no review record. Only a User action or local creation can supply one. */
  private needsReview(id: string): boolean {
    const imported = id.startsWith("rtn_copy_");
    if (!imported && !this.p.settings().copy) return false;
    if (this.getState("routineReviewed:" + id) === true) return false;
    if (imported) return true;
    // A legacy chat card and its Routine share the same ID suffix (routineIdOfApproval).
    const { approvals } = schema;
    const card = this.db
      .select({ id: approvals.id })
      .from(approvals)
      .where(
        and(
          eq(approvals.id, id.replace(/^rtn_/, "apr_")),
          eq(approvals.toolName, "create_routine"),
          eq(approvals.status, "approved"),
          eq(approvals.background, false),
        ),
      )
      .get();
    return !card;
  }

  /** Only the authenticated Routine details route can accept the full prompt. No Run starts here. */
  reviewRoutine(id: string, prompt: string): RoutineDetail {
    const row = this.routineRow(id);
    if (!row) throw new Error("[not_found] Routine not found");
    if (!this.needsReview(id) || row.prompt !== prompt) throw new Error("[conflict] Review this Routine again.");
    // An older copy can have an active schedule. Review must never activate it.
    if (row.status !== "paused") {
      this.db
        .update(schema.routines)
        .set({ status: "paused", nextRunAt: null })
        .where(eq(schema.routines.id, id))
        .run();
    }
    this.setState("routineReviewed:" + id, true);
    return this.routineDetail(id)!;
  }

  private toRoutine(r: typeof schema.routines.$inferSelect): RoutineView {
    const reviewRequired = this.needsReview(r.id);
    return {
      id: r.id,
      reviewRequired,
      botId: this.p.botId,
      title: r.title,
      prompt: r.prompt,
      schedule: r.schedule,
      timezone: r.timezone,
      catchUp: r.catchUp,
      execution: r.execution,
      codingAgent: null,
      status: reviewRequired ? "paused" : r.status,
      watch: (r.watch as WatchBeforeWake | null) ?? null,
      targetChannelId: r.targetChannelId ?? null,
      nextRunAt: reviewRequired ? null : this.iso(r.nextRunAt),
      lastRunAt: this.iso(r.lastRunAt),
      createdAt: new Date(r.createdAt).toISOString(),
      cadence: describeSchedule(r.schedule),
    };
  }

  listRoutines(): RoutineView[] {
    return this.db
      .select()
      .from(schema.routines)
      .all()
      .map((r) => this.toRoutine(r))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  getRoutine(id: string): RoutineView | null {
    const r = this.routineRow(id);
    return r ? this.toRoutine(r) : null;
  }

  routineDetail(id: string): RoutineDetail | null {
    const routine = this.getRoutine(id);
    if (!routine) return null;
    return { routine, runs: this.runs({ routineId: id, limit: 20 }), missed: this.missedRuns(id) };
  }

  /** The values of a Routine that an Approval shows, or null. */
  routineSnapshot(id: string): RoutineSnapshot | null {
    const r = this.routineRow(id);
    if (!r) return null;
    return {
      title: r.title,
      prompt: r.prompt,
      schedule: r.schedule,
      timezone: r.timezone,
      execution: r.execution,
      status: this.needsReview(id) ? "paused" : r.status,
      watchUrl: (r.watch as WatchBeforeWake | null)?.target ?? null,
    };
  }

  /** A new Routine with each default filled in, so the User confirms exactly what is saved. */
  async resolveNewRoutine(raw: unknown) {
    const { title, prompt, schedule, timezone, execution, watchUrl } = CreateRoutineInput.parse(raw);
    return {
      title,
      prompt,
      schedule,
      timezone: timezone ?? (await this.p.timezone()),
      execution: execution ?? "cloud",
      ...(watchUrl ? { watchUrl: publicHttpsAddress(watchUrl)! } : {}),
    };
  }

  /** The card in chat for a new Routine. It gives the same card again after the User selected a time. */
  async resolveRoutineCard(raw: { choices?: Parameters<typeof routineChoices>[1] }): Promise<RoutineCard> {
    const routine = await this.resolveNewRoutine(raw);
    const { schedule, timezone } = routine;
    return { ...routine, choices: routineChoices({ schedule, timezone }, raw.choices) };
  }

  /**
   * The User selected `Create routine` on the card. This has no `await`, so the caller can save the
   * Routine and the answer together. Call `scheduleRoutine` after it.
   */
  addRoutineFromCard(id: string, card: RoutineCard): void {
    this.insertRoutine(id, card, card.timezone, null);
  }

  /** Creation after an Approval in Desk (the Bot calls this through `create_routine`). */
  async createRoutine(raw: unknown): Promise<RoutineView> {
    const input = CreateRoutineInput.parse(raw);
    const targetChannelId = input.channel ? await this.channelId(input.channel) : null;
    const id = `rtn_${crypto.randomUUID()}`;
    this.insertRoutine(id, input, input.timezone ?? (await this.p.timezone()), targetChannelId);
    await this.scheduleRoutine(id);
    return this.getRoutine(id)!;
  }

  /** No alarm or Approval exists for a Routine imported from another User. */
  addPausedRoutine(input: Pick<CreateRoutineInput, "title" | "prompt" | "schedule"> & { timezone: string }): void {
    this.insertRoutine("rtn_copy_" + crypto.randomUUID(), input, input.timezone, null, "paused");
  }

  private insertRoutine(
    id: string,
    input: CreateRoutineInput,
    timezone: string,
    targetChannelId: string | null,
    status: "active" | "paused" = "active",
  ): void {
    if (this.db.select({ id: schema.routines.id }).from(schema.routines).all().length >= MAX_ROUTINES_PER_BOT) {
      throw new ProactivityLimitError(`A Bot can have at most ${MAX_ROUTINES_PER_BOT} routines`);
    }
    this.db
      .insert(schema.routines)
      .values({
        id,
        title: input.title,
        prompt: input.prompt,
        schedule: input.schedule,
        timezone,
        catchUp: input.catchUp ?? "run-once",
        execution: input.execution ?? "cloud",
        codingAgent: null,
        status,
        watch: input.watchUrl ? urlWatch(input.watchUrl) : null,
        targetChannelId,
        scheduleId: null,
        nextRunAt: null,
        lastRunAt: null,
        createdAt: this.now().getTime(),
      })
      .run();
    if (status === "active" && this.p.settings().copy) this.setState("routineReviewed:" + id, true);
    logEvent("info", "routine.created", { botId: this.p.botId, routineId: id });
  }

  async updateRoutine(id: string, raw: unknown): Promise<RoutineView> {
    const input = UpdateRoutineInput.parse(raw);
    const row = this.routineRow(id);
    if (!row) throw new Error("[not_found] Routine not found");
    if (this.needsReview(id)) throw new Error("[conflict] Review the prompt in Routines first.");
    const watch = input.watchUrl === undefined ? row.watch : input.watchUrl === null ? null : urlWatch(input.watchUrl);
    const targetChannelId =
      input.channel === undefined
        ? row.targetChannelId
        : input.channel === null
          ? null
          : await this.channelId(input.channel);
    this.db
      .update(schema.routines)
      .set({
        targetChannelId,
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
        ...(input.schedule !== undefined ? { schedule: input.schedule } : {}),
        ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
        ...(input.catchUp !== undefined ? { catchUp: input.catchUp } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.execution !== undefined ? { execution: input.execution } : {}),
        codingAgent: null,
        watch,
      })
      .where(eq(schema.routines.id, id))
      .run();
    await this.scheduleRoutine(id);
    return this.getRoutine(id)!;
  }

  private async channelId(slug: string): Promise<string> {
    const id = this.p.resolveChannel ? await this.p.resolveChannel(slug.replace(/^#/, "")) : null;
    if (!id) throw new Error("[not_found] Channel not found");
    return id;
  }

  async deleteRoutine(id: string): Promise<boolean> {
    const row = this.routineRow(id);
    if (!row) return false;
    if (row.scheduleId) await this.p.scheduler.cancel(row.scheduleId).catch(() => undefined);
    this.db.delete(schema.routines).where(eq(schema.routines.id, id)).run();
    this.db
      .delete(schema.settings)
      .where(eq(schema.settings.key, "routineReviewed:" + id))
      .run();
    return true;
  }

  /** Compute the next absolute Run time in the Routine's timezone and (re)place its alarm. */
  async scheduleRoutine(id: string, after: Date = this.now()): Promise<Date | null> {
    const row = this.routineRow(id);
    if (!row || this.needsReview(id)) return null;
    if (row.scheduleId) await this.p.scheduler.cancel(row.scheduleId).catch(() => undefined);
    const next = nextRoutineRun(row, after);
    const scheduleId = next
      ? await this.p.scheduler.schedule(next, "fireRoutine", { routineId: id, scheduledFor: next.toISOString() })
      : null;
    this.db
      .update(schema.routines)
      .set({ scheduleId, nextRunAt: next ? next.getTime() : null })
      .where(eq(schema.routines.id, id))
      .run();
    return next;
  }

  /** The User changed timezone: Routines that followed the old one move, then every alarm is recomputed. */
  async onTimezoneChanged(previous: string, next: string): Promise<void> {
    if (previous !== next) {
      this.db.update(schema.routines).set({ timezone: next }).where(eq(schema.routines.timezone, previous)).run();
    }
    await this.scheduleAll();
  }

  /** Each alarm again, from now. */
  async scheduleAll(restoring?: BotSettings): Promise<void> {
    for (const r of this.db.select().from(schema.routines).all()) await this.scheduleRoutine(r.id);
    await this.reconcile("heartbeat", true, restoring);
    await this.reconcile("dream", true, restoring);
  }

  /** `fireRoutine` alarm. Reschedules first, so one failure never stops the Routine. */
  async fireRoutine(payload: {
    routineId: string;
    scheduledFor?: string;
  }): Promise<"started" | "skipped" | "missed" | "unchanged"> {
    const row = this.routineRow(payload.routineId);
    if (!row || row.status === "paused" || this.needsReview(row.id)) return "skipped";
    const scheduledFor = payload.scheduledFor ? new Date(payload.scheduledFor) : this.now();
    const after = new Date(Math.max(this.now().getTime(), scheduledFor.getTime()));
    await this.scheduleRoutine(row.id, after);
    // M5 `Pause this Bot`: scheduled work waits (no Missed Run card), the next alarm stays.
    if (this.p.settings().paused) return "skipped";
    this.db
      .update(schema.routines)
      .set({ lastRunAt: this.now().getTime() })
      .where(eq(schema.routines.id, row.id))
      .run();

    const execution = await this.pickExecution(row);
    if (!execution) {
      await this.recordMissed(row.id, scheduledFor, noExecutorReason(row.execution));
      return "missed";
    }
    if (execution !== row.execution)
      logEvent("info", "routine.fallback", { botId: this.p.botId, routineId: row.id, kind: execution });
    if (row.watch && !(await this.watchChanged(row.id, row.watch as WatchBeforeWake))) {
      this.p.memory.logActivity({
        kind: "routine",
        summary: row.title,
        detail: "No changes",
        timezone: await this.p.timezone(),
      });
      return "unchanged";
    }
    const result = await this.startRun({
      origin: "routine",
      prompt: row.prompt,
      routineId: row.id,
      execution,
    });
    if (result.status === "paused") return "skipped";
    if (result.status === "run-limit") {
      await this.recordMissed(row.id, scheduledFor, "run-limit");
      return "missed";
    }
    return "started";
  }

  /** Where this Routine can run now (a Desktop Routine can fall back to the Computer), or null. */
  private async pickExecution(row: { execution: ExecutionTarget }): Promise<ExecutionTarget | null> {
    if (row.execution !== "cloud" && this.p.resolveExecution) return this.p.resolveExecution(row.execution);
    return (await executorAvailable(row.execution, { botId: this.p.botId })) ? row.execution : null;
  }

  /**
   * `Run now` in the Routine details. Does not move the schedule. A second request starts no
   * second Run while the first one works.
   */
  async runRoutineNow(id: string): Promise<RunNowResult> {
    return this.startRoutine(id, { onlyIfIdle: true });
  }

  /** Start a Routine outside its schedule: `Run now`, or the Catch-up of a Missed Run. */
  private async startRoutine(
    id: string,
    options: { onlyIfIdle?: boolean; missedId?: string } = {},
  ): Promise<RunNowResult> {
    const row = this.routineRow(id);
    if (!row) throw new Error("[not_found] Routine not found");
    if (this.needsReview(id)) throw new Error("[conflict] Review the prompt in Routines first.");
    if (this.p.settings().paused) return { runId: "", status: "paused" };
    const execution = await this.pickExecution(row);
    if (!execution) return { runId: "", status: noExecutorReason(row.execution) };
    const timezone = await this.p.timezone();
    // No `await` from here to the Run row in `startRunIn`: two clicks at the same time start one Run.
    if (options.onlyIfIdle && canStartRun(this.runsToday(timezone), this.p.settings().runLimit)) {
      const working = this.workingRun(id);
      if (working) return { runId: working.id, status: "already-running" };
    }
    const { missedId } = options;
    // Another click, `Skip`, or the Catch-up can answer the same Missed Run during the `await`s above.
    if (missedId && !this.isMissedPending(missedId)) throw new Error(MISSED_HANDLED);
    return this.startRunIn(
      timezone,
      { origin: "routine", prompt: row.prompt, routineId: row.id, execution },
      missedId ? () => this.saveMissed([missedId], "caught-up") : undefined,
    );
  }

  private isMissedPending(id: string): boolean {
    const row = this.db
      .select({ resolution: schema.missedRuns.resolution })
      .from(schema.missedRuns)
      .where(eq(schema.missedRuns.id, id))
      .get();
    return row?.resolution === "pending";
  }

  /** The first answer stays: only a pending Missed Run changes. */
  private saveMissed(ids: string[], resolution: "caught-up" | "skipped"): void {
    this.db
      .update(schema.missedRuns)
      .set({ resolution })
      .where(and(inArray(schema.missedRuns.id, ids), eq(schema.missedRuns.resolution, "pending")))
      .run();
  }

  /** The Run of a Routine that works now. A Run older than one day is stuck and does not count. */
  private workingRun(routineId: string) {
    return this.db
      .select({ id: schema.runs.id })
      .from(schema.runs)
      .where(
        and(
          eq(schema.runs.routineId, routineId),
          eq(schema.runs.status, "running"),
          gte(schema.runs.startedAt, this.now().getTime() - DAY_MS),
        ),
      )
      .get();
  }

  /** Watch-before-wake: a deterministic URL hash decides if the Model wakes up. */
  private async watchChanged(routineId: string, watch: WatchBeforeWake): Promise<boolean> {
    if (watch.kind !== "url-hash") return true;
    try {
      const bytes = await readWatchPage(watch.target, { fetch: this.p.fetch, resolveHost: this.p.resolveHost });
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
      if (watch.lastHash === hash) return false;
      this.db
        .update(schema.routines)
        .set({ watch: { ...watch, lastHash: hash } })
        .where(eq(schema.routines.id, routineId))
        .run();
      return true;
    } catch (error) {
      logEvent("warn", "routine.watch_failed", { botId: this.p.botId, routineId, ...errorFields(error) });
      return true;
    }
  }

  // ------------------------------------------------------- Missed Runs

  private toMissed(r: typeof schema.missedRuns.$inferSelect): MissedRun {
    return {
      id: r.id,
      botId: this.p.botId,
      routineId: r.routineId,
      scheduledFor: new Date(r.scheduledFor).toISOString(),
      reason: r.reason,
      resolution: r.resolution,
      createdAt: new Date(r.createdAt).toISOString(),
    };
  }

  missedRuns(routineId?: string): MissedRun[] {
    return this.db
      .select()
      .from(schema.missedRuns)
      .where(routineId ? eq(schema.missedRuns.routineId, routineId) : undefined)
      .orderBy(desc(schema.missedRuns.scheduledFor))
      .all()
      .map((r) => this.toMissed(r));
  }

  async recordMissed(routineId: string, scheduledFor: Date, reason: MissedRun["reason"]): Promise<MissedRun> {
    const row = {
      id: `miss_${crypto.randomUUID()}`,
      routineId,
      scheduledFor: scheduledFor.getTime(),
      reason,
      resolution: "pending" as const,
      createdAt: this.now().getTime(),
    };
    this.db.insert(schema.missedRuns).values(row).run();
    const routine = this.routineRow(routineId);
    const title = routine?.title ?? "A routine";
    const name = this.p.botName();
    const why =
      reason === "desktop-offline"
        ? "Your Desktop was offline."
        : reason === "computer-unavailable"
          ? "Your Computer was not available."
          : reason === "run-limit"
            ? "It reached today's Run limit."
            : "Nothing could run it.";
    await this.p.putDesk({
      type: "missed-run",
      botId: this.p.botId,
      refId: row.id,
      title: `${title} didn’t run`,
      body: `${name} could not run ${title.toLowerCase()}. ${why}`,
      state: "open",
      meta: { source: title, routineId },
    });
    this.p.memory.logActivity({ kind: "routine", summary: title, detail: "Missed", timezone: await this.p.timezone() });
    return this.toMissed(row);
  }

  /** Missed Run card: `Run now` (Catch-up) or `Skip`. One Missed Run starts at most one Run. */
  async resolveMissed(id: string, action: "run" | "skip"): Promise<MissedRun> {
    const row = this.db.select().from(schema.missedRuns).where(eq(schema.missedRuns.id, id)).get();
    if (!row) throw new Error("[not_found] Missed Run not found");
    if (row.resolution !== "pending") {
      // Desk can still show the card if it did not get the first answer.
      await this.p.setDeskState?.("missed-run", id, "resolved");
      throw new Error(MISSED_HANDLED);
    }
    if (action === "run") {
      const result = await this.startRoutine(row.routineId, { missedId: id });
      if (result.status === "paused") throw new Error("[conflict] This Bot is paused. Resume it in the Bot Panel.");
      if (result.status === "run-limit") throw new Error("[conflict] Today's Run limit is reached");
      if (result.status !== "started") throw new Error("[conflict] No Desktop or Computer is available");
    } else this.saveMissed([id], "skipped");
    await this.p.setDeskState?.("missed-run", id, "resolved");
    return this.toMissed(this.db.select().from(schema.missedRuns).where(eq(schema.missedRuns.id, id)).get()!);
  }

  /**
   * An executor came back (M3 seam): run at most one Catch-up per Routine (the newest Missed Run
   * inside the 12-hour window, when `catchUp` is `run-once`) and skip the rest.
   */
  async catchUp(): Promise<{ caughtUp: string[]; skipped: string[] }> {
    // The Missed Runs of a paused Bot stay on Desk, and the User answers them.
    if (this.p.settings().paused) return { caughtUp: [], skipped: [] };
    const pending = this.db.select().from(schema.missedRuns).where(eq(schema.missedRuns.resolution, "pending")).all();
    const byRoutine = new Map<string, typeof pending>();
    for (const m of pending) byRoutine.set(m.routineId, [...(byRoutine.get(m.routineId) ?? []), m]);
    const caughtUp: string[] = [];
    const skipped: string[] = [];
    for (const [routineId, rows] of byRoutine) {
      const routine = this.routineRow(routineId);
      const plan = planCatchUp(
        routine?.catchUp ?? "skip",
        rows.map((r) => this.toMissed(r)),
        this.now(),
      );
      if (plan.runId) {
        const missedId = plan.runId;
        const result = routine
          ? await this.startRoutine(routineId, { missedId }).catch((error: unknown) => {
              // The User answered it at the same time.
              if (this.isMissedPending(missedId)) throw error;
              return null;
            })
          : null;
        if (result?.status === "started") {
          await this.p.setDeskState?.("missed-run", plan.runId, "resolved");
          caughtUp.push(plan.runId);
        }
      }
      if (plan.skipIds.length > 0) {
        this.saveMissed(plan.skipIds, "skipped");
        for (const id of plan.skipIds) await this.p.setDeskState?.("missed-run", id, "resolved");
        skipped.push(...plan.skipIds);
      }
    }
    return { caughtUp, skipped };
  }

  // -------------------------------------------------------------- Heartbeat

  private activityVersion = 0;

  async resumeBackground(): Promise<void> {
    this.activityVersion++;
    this.setState(STATE.inactive, false);
    await this.onSettingsChanged();
  }

  private async inactive(): Promise<boolean> {
    if (this.getState<boolean>(STATE.inactive)) return true;
    const version = this.activityVersion;
    if (!this.p.backgroundActive || (await this.p.backgroundActive())) return false;
    if (version === this.activityVersion) {
      this.setState(STATE.inactive, true);
      await this.onSettingsChanged();
    }
    return true;
  }

  private alarmQueue = Promise.resolve();

  // Startup, a settings change and a fired alarm can overlap while the scheduler waits.
  private reconcile(callback: "heartbeat" | "dream", replace = false, restoring?: BotSettings): Promise<Date | null> {
    const task = this.alarmQueue.then(async () => {
      const key = STATE[callback];
      const state = this.getState<{ id: string | null; at: number | null }>(key);
      const settings = restoring ?? this.p.settings();
      const enabled =
        !this.getState<boolean>(STATE.inactive) &&
        !settings.paused &&
        (callback === "heartbeat" ? settings.heartbeat : settings.dreaming).enabled;
      if (state?.id) {
        if (enabled && !replace && state.at && (await this.p.scheduler.exists(state.id))) return new Date(state.at);
        await this.p.scheduler.cancel(state.id);
      }
      if (!enabled && !state?.id) return null;
      const next = !enabled
        ? null
        : callback === "heartbeat"
          ? nextHeartbeat(settings.heartbeat, await this.p.timezone(), this.p.clock)
          : nextDreamingRun(await this.p.timezone(), this.now(), settings.dreaming.time);
      const id = next ? await this.p.scheduler.schedule(next, callback, {}) : null;
      this.setState(key, { ...this.getState<object>(key), id, at: next?.getTime() ?? null });
      return next;
    });
    this.alarmQueue = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  scheduleHeartbeat() {
    return this.reconcile("heartbeat", true);
  }

  /** `heartbeat` alarm. */
  async heartbeat(): Promise<"started" | "no-key" | "quiet" | "off" | "run-limit"> {
    const settings = this.p.settings();
    if (settings.heartbeat.enabled && !settings.paused && (await this.inactive())) return "off";
    await this.scheduleHeartbeat();
    if (!settings.heartbeat.enabled || settings.paused) return "off";
    const timezone = await this.p.timezone();
    if (isInQuietHours(this.now(), timezone, settings.heartbeat.quietHours)) return "quiet";
    if (this.p.heartbeatReady && !(await this.p.heartbeatReady())) return "no-key";
    const apps = this.p.connectedApps ? await this.p.connectedApps().catch(() => []) : [];
    const result = await this.startRun({ origin: "heartbeat", prompt: heartbeatPrompt(apps) });
    return result.status === "paused" ? "off" : result.status;
  }

  // --------------------------------------------------------------- Dreaming

  scheduleDream() {
    return this.reconcile("dream", true);
  }

  lastDreamAt(): string | null {
    const state = this.getState<{ lastAt?: number }>(STATE.dream);
    return state?.lastAt ? new Date(state.lastAt).toISOString() : null;
  }

  /**
   * `dream` alarm (and `Run now` in development): at most one Dreaming Run per local day, skipped
   * on empty days, counted against the Run budget. Posts a `dreaming` Desk summary.
   */
  async dream(
    options: { reschedule?: boolean } = {},
  ): Promise<"done" | "skipped-empty" | "off" | "already" | "run-limit"> {
    const settings = this.p.settings();
    if (settings.dreaming.enabled && !settings.paused && (await this.inactive())) return "off";
    if (options.reschedule !== false) await this.scheduleDream();
    if (!settings.dreaming.enabled || settings.paused) return "off";
    const timezone = await this.p.timezone();
    const today = localDayKey(this.now(), timezone);
    const state = this.getState<Record<string, unknown>>(STATE.dream) ?? {};
    if (state.lastDay === today) return "already";
    const empty = this.p.memory.dreamingActivity(this.now().getTime() - DAY_MS).length === 0;
    if (empty) return "skipped-empty";
    const started = await this.startRun({ origin: "dreaming", prompt: "Dreaming" });
    if (started.status !== "started") return started.status === "paused" ? "off" : "run-limit";
    this.setState(STATE.dream, {
      ...this.getState<Record<string, unknown>>(STATE.dream),
      lastDay: today,
      lastAt: this.now().getTime(),
    });
    try {
      const result = await runDreaming({
        store: this.p.memory,
        clock: this.p.clock,
        botName: this.p.settings().copy ? "Shared Bot" : this.p.botName(),
        runId: started.runId,
        plan: await this.p.dreamPlanner(),
        ...(this.p.queueProposal ? { onProposal: this.p.queueProposal } : {}),
      });
      this.finishRun(started.runId, "done");
      const n = result.changes.length;
      const detail = n === 1 ? "1 change to long-term memory" : `${n} changes to long-term memory`;
      this.p.memory.logActivity({ kind: "dreaming", summary: "Dreaming", detail, timezone });
      if (n > 0) {
        await this.p.putDesk({
          type: "dreaming",
          botId: this.p.botId,
          refId: started.runId,
          title: "Memory updated overnight",
          body: n === 1 ? "1 change" : `${n} changes`,
          state: "resolved",
          meta: { source: "Dreaming", runId: started.runId },
        });
      }
      await this.archiveOldActivity(timezone);
      logEvent("info", "dream.done", {
        botId: this.p.botId,
        runId: started.runId,
        changes: n,
        proposals: result.proposals.length,
      });
      return "done";
    } catch (error) {
      this.finishRun(started.runId, "failed");
      logEvent("warn", "dream.failed", { botId: this.p.botId, ...errorFields(error) });
      return "done";
    }
  }

  /** Copy Activity Log days older than 7 days to R2 (still searchable in SQLite). */
  private async archiveOldActivity(timezone: string): Promise<void> {
    if (!this.p.archive) return;
    const cutoff = localDayKey(this.now().getTime() - 7 * 86_400_000, timezone);
    const rows = this.p.memory.unarchivedBefore(cutoff);
    if (rows.length === 0) return;
    const byDay: Record<string, unknown[]> = {};
    for (const r of rows) (byDay[r.day] ??= []).push(r);
    try {
      await this.p.archive(byDay);
      this.p.memory.markArchived(rows.map((r) => r.id));
    } catch (error) {
      logEvent("warn", "activity.archive_failed", { botId: this.p.botId, ...errorFields(error) });
    }
  }

  /** Place Heartbeat and Dreaming alarms when they are missing (each DO start, idempotent). */
  async ensureSchedules(): Promise<void> {
    // A restart between the answer on a Routine card and its alarm leaves a Routine without an alarm.
    const lost = this.db
      .select({ id: schema.routines.id })
      .from(schema.routines)
      .where(and(eq(schema.routines.status, "active"), isNull(schema.routines.scheduleId)))
      .all();
    for (const { id } of lost) {
      await this.scheduleRoutine(id).catch((error: unknown) =>
        logEvent("warn", "proactivity.schedule_failed", { botId: this.p.botId, routineId: id, ...errorFields(error) }),
      );
    }
    await this.onSettingsChanged({});
  }

  async onSettingsChanged(changed: { heartbeat?: unknown; dreaming?: unknown } = {}): Promise<void> {
    await this.reconcile("heartbeat", changed.heartbeat !== undefined);
    await this.reconcile("dream", changed.dreaming !== undefined);
  }

  // --------------------------------------------------------------- Triggers

  private toTrigger(r: typeof schema.triggers.$inferSelect): TriggerView {
    return {
      id: r.id,
      botId: this.p.botId,
      source: r.source,
      app: r.app,
      event: r.event,
      prompt: r.prompt,
      status: r.status,
      debounceMs: r.debounceMs,
      title: r.title,
      accountId: r.accountId,
      createdAt: new Date(r.createdAt).toISOString(),
      lastFiredAt: this.iso(r.lastFiredAt),
    };
  }

  listTriggers(): TriggerView[] {
    return this.db
      .select()
      .from(schema.triggers)
      .all()
      .map((r) => this.toTrigger(r));
  }

  /**
   * One time: a Trigger from before #235 gets the account of its connection. When nobody knows the account, the Trigger
   * pauses, because no event can wake it. The User can resume it with an account. `pauseUnknown: false` leaves that to
   * the next call, for a step that must change nothing.
   */
  async matchTriggerAccounts({ pauseUnknown = true } = {}): Promise<void> {
    if (!this.p.accountsOfOldTriggers || this.getState(STATE.triggerAccounts)) return;
    const { triggers } = schema;
    const old = and(eq(triggers.source, "composio"), isNull(triggers.accountId));
    const rows = this.db.select().from(triggers).where(old).all();
    const found =
      rows.length > 0
        ? await this.p.accountsOfOldTriggers(rows.map(({ id, app, createdAt }) => ({ id, app, createdAt })))
        : {};
    let unknown = 0;
    for (const { id } of rows) {
      const accountId = found[id] ?? null;
      if (!accountId) unknown += 1;
      if (!accountId && !pauseUnknown) continue;
      this.db
        .update(triggers)
        .set(accountId ? { accountId } : { status: "paused" })
        .where(and(eq(triggers.id, id), isNull(triggers.accountId)))
        .run();
    }
    if (unknown > 0 && !pauseUnknown) return;
    if (unknown > 0) logEvent("warn", "trigger.account_unknown", { botId: this.p.botId, count: unknown });
    this.setState(STATE.triggerAccounts, true);
  }

  /** The values of a Trigger that an Approval shows, or null. */
  triggerSnapshot(id: string): TriggerSnapshot | null {
    const t = this.db.select().from(schema.triggers).where(eq(schema.triggers.id, id)).get();
    if (!t) return null;
    return {
      app: t.app,
      event: t.event,
      title: t.title,
      prompt: t.prompt,
      debounceMs: t.debounceMs,
      status: t.status,
      account: t.accountId,
    };
  }

  /** A new Trigger with each default filled in, so the User confirms exactly what is saved. */
  resolveNewTrigger(raw: unknown): NewTrigger {
    const { app, event, title, prompt, debounceMs, account } = CreateTriggerInput.parse(raw);
    return {
      app: app.toLowerCase(),
      event,
      title,
      prompt,
      debounceMs: debounceMs ?? DEFAULT_TRIGGER_DEBOUNCE_MS,
      account: account ?? null,
    };
  }

  /**
   * Checks an `Approve` of a Trigger change before the answer is saved, so an error shows on the card
   * and the card stays open. An Approval from an older version does not have all values: it never passes.
   * Returns the App of the Trigger.
   */
  async checkTriggerApproval(toolName: TriggerChangeTool, shown: unknown): Promise<string> {
    const seen = toolName === "create_trigger" ? undefined : SeenTrigger.safeParse(shown).data;
    const app = (seen?.trigger ?? NewTrigger.safeParse(shown).data)?.app;
    if (!app) {
      throw codedError("bad_request", "This request does not have all values. Select Deny, then ask the Bot again.");
    }
    if (toolName !== "pause_trigger") await this.checkTriggerApp(app);
    // Only the status of a saved Trigger can change.
    if (seen && this.triggerSnapshot(seen.triggerId)?.status !== seen.trigger.status) {
      throw codedError("bad_request", "The Trigger changed after this request. Select Deny, then ask the Bot again.");
    }
    return app;
  }

  private async checkTriggerApp(app: string): Promise<void> {
    const state = await this.p.appState?.(app);
    if (state === "connected") return;
    const name = appName(app);
    throw codedError(
      "bad_request",
      state === "off"
        ? `${name} is off for this Bot. Turn it on, then approve again.`
        : appConnectionType(app) === "mcp"
          ? `A Trigger of ${name} needs Composio. Connect ${name} through Composio in Settings, then approve again.`
          : `${name} is not connected. Connect it in Settings, then approve again.`,
    );
  }

  private triggerWrites = 0;

  /** Mark the hub entry incomplete before the local write. A crash then leaves the next event free to check this Bot. */
  private async changeTriggers<T>(write: () => T): Promise<T> {
    this.triggerWrites++;
    let version;
    let result;
    try {
      version = await this.p.invalidateTriggerRoutes?.();
      result = write();
    } finally {
      this.triggerWrites--;
    }
    if (version) await this.publishTriggerRoutes(version);
    return result;
  }

  private async publishTriggerRoutes(version: string): Promise<void> {
    // A concurrent event can check this Bot, but must not cache the state before a pending write.
    if (this.triggerWrites || !this.p.saveTriggerRoutes) return;
    try {
      const { app, event, accountId, status } = schema.triggers;
      const rows = this.db.select({ app, event, accountId, status }).from(schema.triggers).all();
      if (rows.some((r) => !r.accountId && r.status === "active")) return;
      await this.p.saveTriggerRoutes(version, rows);
    } catch {
      logEvent("warn", "trigger.index_failed", { botId: this.p.botId });
    }
  }

  /** Only after an Approval (the Bot calls this through `create_trigger`). */
  createTrigger(raw: unknown): Promise<TriggerView> {
    return this.changeTriggers(() => {
      const { account: accountId, ...values } = this.resolveNewTrigger(raw);
      const row = {
        ...values,
        accountId,
        id: `trg_${crypto.randomUUID()}`,
        source: "composio" as const,
        status: "active" as const,
        lastFiredAt: null,
        createdAt: this.now().getTime(),
      };
      this.db.insert(schema.triggers).values(row).run();
      return this.toTrigger(row);
    });
  }

  /** `accountId`: the account on the card of a resume. */
  setTriggerStatus(
    id: string,
    status: "active" | "paused",
    accountId?: string,
    check?: () => void,
  ): Promise<TriggerView> {
    return this.changeTriggers(() => {
      check?.();
      const row = this.db.select().from(schema.triggers).where(eq(schema.triggers.id, id)).get();
      if (!row) throw new Error("[not_found] Trigger not found");
      const values = { status, ...(accountId ? { accountId } : {}) };
      this.db.update(schema.triggers).set(values).where(eq(schema.triggers.id, id)).run();
      return this.toTrigger({ ...row, ...values });
    });
  }

  deleteTrigger(id: string): Promise<boolean> {
    return this.changeTriggers(() => {
      const row = this.db.select().from(schema.triggers).where(eq(schema.triggers.id, id)).get();
      if (!row) return false;
      this.db.delete(schema.triggers).where(eq(schema.triggers.id, id)).run();
      return true;
    });
  }

  private matchingTriggers(app: string, event: string, account: string) {
    const { triggers } = schema;
    return and(
      eq(triggers.status, "active"),
      eq(triggers.app, app),
      eq(triggers.accountId, account),
      inArray(triggers.event, [event, "*"]),
    );
  }

  /** Check the routing fields before the Worker sends the data. Check again when the data arrives. */
  async acceptsTrigger(app: string, event: string, account: string, rebuild?: string): Promise<boolean> {
    if (!account) return false;
    await this.matchTriggerAccounts();
    if (rebuild !== undefined) await this.publishTriggerRoutes(rebuild);
    if (this.p.settings().paused) return false;
    const key = app.toLowerCase();
    const { triggers } = schema;
    const match = this.db
      .select({ id: triggers.id })
      .from(triggers)
      .where(this.matchingTriggers(key, event, account))
      .get();
    return !!match && !!(await this.p.isAccountOn?.(key, account));
  }

  private readonly eventStarts = new Map<string, Promise<StartSurfaceRunResult>>();

  /** The Run primary key is the durable claim. Only an interrupted start has no turn on redelivery. */
  async startEvent(
    runId: string,
    start: () => Promise<StartSurfaceRunResult>,
    acceptNew = true,
  ): Promise<StartSurfaceRunResult> {
    const known = this.db.select().from(schema.runs).where(eq(schema.runs.id, runId)).get();
    const starting = this.eventStarts.get(runId);
    // A Usage warning can itself wait for the repeated webhook. A saved claim needs no wait.
    if (starting && known) return { status: "started", runId, repeated: true };
    if (starting) {
      const result = await starting;
      return result.status === "started" ? { ...result, repeated: true } : result;
    }
    if (known) {
      if (known.status !== "running" || this.p.hasTurn?.(runId) !== false)
        return { status: "started", runId, repeated: true };
      this.db.delete(schema.runs).where(eq(schema.runs.id, runId)).run();
    } else if (!acceptNew) return { status: "paused", runId };
    const pending = start().finally(() => this.eventStarts.delete(runId));
    this.eventStarts.set(runId, pending);
    return pending;
  }

  /**
   * A verified Composio event: start one Run per matching active Trigger (debounced per source). Only a Trigger of the
   * account of the event wakes, and only while this Bot can use that account. Else the Bot never gets the event data.
   *
   * Composio sends an event again when a delivery fails. The ID of the Run comes from the Trigger and the event, so the
   * first delivery that starts the Run is the only one, also when the Run failed or the User stopped it.
   */
  async onTriggerEvent(event: TriggerEventInput): Promise<string[]> {
    const { account } = event;
    if (this.p.settings().paused || !account) return [];
    await this.matchTriggerAccounts();
    const app = event.app.toLowerCase();
    const { triggers } = schema;
    const wakes = this.matchingTriggers(app, event.event, account);
    const matches = this.db.select({ id: triggers.id }).from(triggers).where(wakes).all();
    const started: string[] = [];
    if (matches.length === 0) return started;
    const timezone = await this.p.timezone();
    for (const { id } of matches) {
      const runId = await eventRunId(id, event.eventId);
      // The User can turn the account off, or pause the Trigger, while an earlier Run starts.
      if (!(await this.p.isAccountOn?.(app, account))) return started;
      const t = this.db
        .select()
        .from(triggers)
        .where(and(wakes, eq(triggers.id, id)))
        .get();
      if (!t) continue;
      const last = t.lastFiredAt === null ? null : new Date(t.lastFiredAt);
      const data = JSON.stringify(event.data).slice(0, 4000);
      const prompt = `${t.prompt}\n\nEvent: ${event.event} from ${event.app}.\nData: ${data}`;
      // No `await` comes between the checks above and the Run row.
      const result = await this.startEvent(
        runId,
        () =>
          this.startRunIn(
            timezone,
            { runId, origin: "trigger", triggerId: id, prompt },
            () => this.db.update(triggers).set({ lastFiredAt: this.now().getTime() }).where(eq(triggers.id, id)).run(),
            async () =>
              !!(await this.p.isAccountOn?.(app, account)) &&
              !!this.db
                .select({ id: triggers.id })
                .from(triggers)
                .where(and(wakes, eq(triggers.id, id)))
                .get(),
          ),
        shouldFireTrigger(last, this.now(), t.debounceMs),
      );
      if (result.status === "started" && !result.repeated) started.push(result.runId);
    }
    return started;
  }

  // --------------------------------------------------------- mark_reported

  markReported(items: string[]): number {
    const now = this.now().getTime();
    for (const item of items) {
      this.db
        .insert(schema.reportedItems)
        .values({ key: reportedKey(item), reportedAt: now })
        .onConflictDoNothing()
        .run();
    }
    if (items.length > 0) {
      const day = Math.floor(now / DAY_MS);
      try {
        if (this.getState<number>(STATE.reportedCleanup) !== day) {
          this.setState(STATE.reportedCleanup, day);
          this.pruneReported();
        }
      } catch {
        logEvent("warn", "reported.cleanup_failed", { botId: this.p.botId });
      }
    }
    return items.length;
  }

  /** Which of `items` were already reported in the retention period. */
  reported(items: string[]): string[] {
    const keys = items.map(reportedKey);
    if (keys.length === 0) return [];
    const found = new Set(
      this.db
        .select()
        .from(schema.reportedItems)
        .where(inArray(schema.reportedItems.key, keys))
        .all()
        .map((r) => r.key),
    );
    return items.filter((i) => found.has(reportedKey(i)));
  }

  /** Drop reported keys older than 90 days. */
  pruneReported(): void {
    this.db
      .delete(schema.reportedItems)
      .where(lt(schema.reportedItems.reportedAt, this.now().getTime() - 90 * DAY_MS))
      .run();
  }

  // ------------------------------------------------------------------ Agenda

  agenda(from: Date, to: Date): AgendaItem[] {
    const runs = this.db
      .select()
      .from(schema.runs)
      .where(
        and(
          gte(schema.runs.startedAt, from.getTime() - 3_600_000),
          lt(schema.runs.startedAt, to.getTime() + 3_600_000),
        ),
      )
      .all()
      .map((r) => this.toRun(r));
    return buildAgenda({
      botId: this.p.botId,
      routines: this.listRoutines(),
      triggers: this.listTriggers(),
      runs,
      missed: this.missedRuns(),
      from,
      to,
    });
  }

  /** The Routine a Run belongs to (Task origin for `create_task` inside a Routine Run). */
  routineOfRun(runId: string): { id: string; title: string } | null {
    const run = this.db.select().from(schema.runs).where(eq(schema.runs.id, runId)).get();
    const routine = run?.routineId ? this.routineRow(run.routineId) : undefined;
    return routine ? { id: routine.id, title: routine.title } : null;
  }

  /** Origin of a background Run for the system prompt. */
  originOf(runId: string): RunOrigin | null {
    return this.db.select().from(schema.runs).where(eq(schema.runs.id, runId)).get()?.origin ?? null;
  }
}

function cleanTitleLine(line: string): string {
  return line
    .trim()
    .replace(/^#+\s+/, "")
    .replace(/^(?:[-*+]\s+|\d+\.\s+)/, "")
    .replace(/\*\*|\*|`+/g, "")
    .replace(/^#+(?:\s+|$)/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extract a clean Desk title and remaining body from a Run reply: strips markdown formatting
 * (`**`, `*`, `` ` ``, `#`) and skips short generic intro lines ending with `:` when a
 * substantive line follows.
 */
export function extractDeskTitleAndBody(text: string): { title: string; body: string } {
  const rawLines = text
    .trim()
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (rawLines.length === 0) return { title: "", body: "" };
  let titleIdx = 0;
  for (let i = 0; i < rawLines.length; i += 1) {
    const cleaned = cleanTitleLine(rawLines[i]!);
    if (!cleaned) continue;
    const isShortIntro = cleaned.endsWith(":") && cleaned.length <= 60;
    titleIdx = i;
    if (!isShortIntro) break;
  }
  const title = cleanTitleLine(rawLines[titleIdx]!).slice(0, 200);
  const body = rawLines
    .slice(titleIdx + 1)
    .join("\n")
    .trim();
  return { title, body };
}
