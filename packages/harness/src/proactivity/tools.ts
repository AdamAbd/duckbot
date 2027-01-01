import {
  canonicalJson,
  describeSchedule,
  ExecutionTarget,
  FiringSchedule,
  MAX_ROUTINE_CHOICES,
  TaskStatus,
  TimeZone,
  WatchUrl,
  type LeaseHolder,
  type RoutineSnapshot,
  type RoutineView,
  type TriggerSnapshot,
} from "@duckbot/domain";
import { z } from "zod";
import type { TaskBoard } from "../tasks/task-board";
import type { TaskStore } from "../tasks/task-store";
import { accountOfCall, approvedAccount, type AppAccountPort } from "../tools/app-accounts";
import type { HarnessTool } from "../tools/types";
import type { Proactivity } from "./engine";

/**
 * Chat-only Proactivity tools (harness.md §4): Users create, edit, and pause Routines and
 * Triggers by asking a Bot in chat; `/routines` is read-only. These tools change only
 * Duck Bot's own records (Action Class `read`, like `request_secret`).
 *
 * A Routine or a Trigger works later with no User present. Each create, change, resume, and delete thus has
 * `alwaysAsk`: no Policy level and no Auto-Review can replace the answer of the User. In a
 * background Run, a pause asks too. `approvalInput` gives the Approval all saved values.
 *
 * A Trigger belongs to one App Account. A new or resumed one gets its account like an App tool: when it is not clear,
 * the User selects it on the card `Which account?`. The Approval of the Trigger shows it.
 *
 * In chat, `create_routine` never saves a Routine. It makes the card, and the answer of the User
 * saves the Routine (`BotAgent.createRoutineFromCard`). The tool then only reports that Routine.
 */

const CreateRoutine = z.object({
  title: z.string().trim().min(1).max(120).describe("Short name, for example 'Morning brief'"),
  prompt: z.string().trim().min(1).max(4000).describe("What to do on each Run, in plain words"),
  schedule: FiringSchedule.describe(
    "5-field cron in the User's local time, hourly or slower. Examples: '0 7 * * *' every day 07:00, '0 8 * * 1-5' weekdays 08:00",
  ),
  timezone: TimeZone.optional().describe("IANA timezone. Leave empty for the User's timezone."),
  watchUrl: WatchUrl.optional().describe(
    "Only wake when this page changes (Watch-before-wake). A public https:// address with a host name",
  ),
  execution: ExecutionTarget.optional().describe("Where it runs: cloud (default), desktop, or computer"),
  choices: z
    .array(
      z.object({
        schedule: FiringSchedule,
        timezone: TimeZone.optional(),
        note: z.string().trim().max(80).optional().describe("Short reason, for example 'Before your first meeting'"),
      }),
    )
    .max(MAX_ROUTINE_CHOICES)
    .optional()
    .describe("In chat: up to 3 times that the User can select on the card. Put the time of `schedule` first."),
});

const TriggerAccount = z
  .string()
  .min(1)
  .max(64)
  .optional()
  .describe(
    "Account ID from `accounts` of find_app_tools, only when the User said which account. Else leave it out: Duck Bot then asks the User.",
  );

const CreateTrigger = z.object({
  app: z.string().trim().min(1).max(64).describe("Connected App, for example 'gmail' or 'github'"),
  event: z.string().trim().min(1).max(128).describe("Composio trigger slug, for example 'GMAIL_NEW_GMAIL_MESSAGE'"),
  title: z.string().trim().min(1).max(120).describe("Plain words, for example 'New email from Dana Lee'"),
  prompt: z.string().trim().min(1).max(4000).describe("What to do when it happens"),
  account: TriggerAccount,
});

const CreateTask = z.object({
  title: z.string().min(1).max(200),
  notes: z.string().max(4000).optional(),
  detail: z.string().max(120).optional().describe("Short line, for example 'PR #42' or 'Waiting on you'"),
  status: TaskStatus.optional(),
});

const UpdateTask = z.object({
  taskId: z.string().min(1),
  status: TaskStatus.optional().describe("todo, in_progress, blocked, or done"),
  title: z.string().min(1).max(200).optional(),
  detail: z.string().max(120).optional(),
  notes: z.string().max(4000).optional(),
});

const ClaimTask = z.object({
  taskId: z.string().min(1),
  minutes: z.number().int().min(1).max(240).optional().describe("Lease length in minutes (default 30)"),
});

const Reported = z.object({ items: z.array(z.string().min(1).max(300)).min(1).max(50) });

const routineOut = (r: ReturnType<Proactivity["listRoutines"]>[number]) => ({
  id: r.id,
  title: r.title,
  cadence: describeSchedule(r.schedule),
  schedule: r.schedule,
  timezone: r.timezone,
  status: r.status,
  execution: r.execution,
  codingAgent: r.codingAgent ?? null,
  nextRunAt: r.nextRunAt,
});

/** `trigger`: the values that the User saw. */
type TriggerCall = { triggerId: string; trigger?: TriggerSnapshot | null; account?: string | null | undefined };

/** A call on one saved Routine, with the values that the User saw. */
type SeenRoutine = { routineId: string; routine?: RoutineSnapshot };

export function proactivityTools(
  engine: Proactivity,
  {
    background,
    createdRoutine,
    accounts,
  }: {
    background: boolean;
    /** The accounts that a Trigger can belong to. Only a unit test leaves it out: `BotAgent` must give it. */
    accounts?: AppAccountPort | undefined;
    /** Chat: the Routine that the User created on the card of this tool call. */
    createdRoutine: (toolCallId: string) => RoutineView | null;
  },
): HarnessTool[] {
  // An unknown id fails before the User gets a question.
  const RoutineId = z.object({
    routineId: z
      .string()
      .min(1)
      .refine((id) => engine.routineSnapshot(id) !== null, { error: "Routine not found. Call list_routines." }),
  });
  const UpdateRoutine = RoutineId.extend({
    title: z.string().trim().min(1).max(120).optional(),
    prompt: z.string().trim().min(1).max(4000).optional(),
    schedule: FiringSchedule.optional(),
    timezone: TimeZone.optional(),
  });
  const withSaved = async <T extends { routineId: string }>(input: T) => ({
    ...input,
    routine: engine.routineSnapshot(input.routineId),
  });
  const savedTitle = ({ routineId, routine }: SeenRoutine) =>
    routine?.title ?? engine.routineSnapshot(routineId)?.title ?? "Routine";
  /** Two Approvals can wait for one Routine. The second one must not run on values that changed. */
  const assertSeen = ({ routineId, routine }: SeenRoutine) => {
    if (!routine || canonicalJson(routine) !== canonicalJson(engine.routineSnapshot(routineId))) {
      throw new Error("[conflict] The Routine changed after the User saw it. Nothing changed. Ask again.");
    }
  };
  const TriggerId = z.object({
    triggerId: z
      .string()
      .min(1)
      .refine((id) => engine.triggerSnapshot(id) !== null, { error: "Trigger not found. Call list_routines." }),
  });
  const withSavedTrigger = async ({ triggerId }: TriggerCall) => ({
    triggerId,
    trigger: engine.triggerSnapshot(triggerId),
  });
  const triggerTitle = ({ triggerId }: TriggerCall) => engine.triggerSnapshot(triggerId)?.title || "Trigger";
  const assertSeenTrigger = ({ triggerId, trigger }: TriggerCall) => {
    if (!trigger || canonicalJson(trigger) !== canonicalJson(engine.triggerSnapshot(triggerId))) {
      throw new Error("[conflict] The Trigger changed after the User saw it. Nothing changed. Ask again.");
    }
  };
  const setTrigger = async (input: TriggerCall, status: "active" | "paused") => {
    const t = await engine.setTriggerStatus(
      input.triggerId,
      status,
      status === "active" ? (input.account ?? undefined) : undefined,
      () => {
        if (status === "active" || background || input.trigger) assertSeenTrigger(input);
      },
    );
    return { id: t.id, title: t.title, status: t.status };
  };
  /** The App and the account of a new or resumed Trigger. */
  const triggerCall = (app: string, named: string | null | undefined) => ({
    target: { app: app.toLowerCase() },
    path: "composio" as const,
    named: named ?? undefined,
  });
  /** What the card shows. Without an account, the App is not connected: the User connects it, then approves. */
  const shownAccount = async (app: string, named: string | null | undefined) =>
    (accounts && (await approvedAccount(accounts, triggerCall(app, named)))) ?? { account: null, accountOf: null };
  /** Its own account, while this Bot can use it. Another one needs the User. */
  const ownAccount = async ({ triggerId, account }: TriggerCall) => {
    const own = engine.triggerSnapshot(triggerId);
    if (!own?.account || (account && account !== own.account)) return account;
    const found = await accounts?.find({ app: own.app });
    return found?.accounts.some((a) => a.id === own.account) ? own.account : account;
  };
  const appOf = ({ triggerId }: TriggerCall) => engine.triggerSnapshot(triggerId)?.app ?? "";
  const tools: Array<HarnessTool<any>> = [
    {
      name: "create_routine",
      description:
        "Propose a Routine: a task this Bot runs on a schedule in the User's timezone. Duck Bot shows a card, and the User selects a time and creates the Routine. The result has the time that the User selected.",
      source: "builtin",
      inputSchema: CreateRoutine,
      actionClass: "read",
      alwaysAsk: true,
      approvalInput: (input: z.infer<typeof CreateRoutine>) =>
        background ? engine.resolveNewRoutine(input) : engine.resolveRoutineCard(input),
      label: () => "Creating a routine",
      summary: (input: z.infer<typeof CreateRoutine>) => `Create a Routine: ${input.title}`,
      execute: async (input: z.infer<typeof CreateRoutine>, ctx) => {
        if (background) return routineOut(await engine.createRoutine(input));
        const routine = createdRoutine(ctx.toolCallId);
        if (!routine) throw new Error("[not_found] This Routine does not exist. Only the User can create it.");
        return routineOut(routine);
      },
    },
    {
      name: "update_routine",
      description:
        "Change a Routine's name, instructions, schedule, or timezone. Duck Bot shows the values and asks the User to confirm.",
      source: "builtin",
      inputSchema: UpdateRoutine,
      actionClass: "read",
      alwaysAsk: true,
      approvalInput: withSaved,
      label: () => "Changing a routine",
      summary: (input: SeenRoutine) => `Change a Routine: ${savedTitle(input)}`,
      execute: async (input: z.infer<typeof UpdateRoutine> & SeenRoutine) => {
        assertSeen(input);
        const { routineId, title, prompt, schedule, timezone } = input;
        return routineOut(await engine.updateRoutine(routineId, { title, prompt, schedule, timezone }));
      },
    },
    {
      name: "pause_routine",
      description: "Pause a Routine. It keeps its settings and stops running.",
      source: "builtin",
      inputSchema: RoutineId,
      actionClass: "read",
      alwaysAsk: background,
      approvalInput: withSaved,
      label: () => "Pausing a routine",
      summary: (input: SeenRoutine) => `Pause a Routine: ${savedTitle(input)}`,
      execute: async (input: SeenRoutine) => {
        // In chat, a pause can run with no question: then there are no values to compare.
        if (background || input.routine) assertSeen(input);
        return routineOut(await engine.updateRoutine(input.routineId, { status: "paused" }));
      },
    },
    {
      name: "resume_routine",
      description: "Resume a paused Routine. Duck Bot asks the User to confirm.",
      source: "builtin",
      inputSchema: RoutineId,
      actionClass: "read",
      alwaysAsk: true,
      approvalInput: withSaved,
      label: () => "Resuming a routine",
      summary: (input: SeenRoutine) => `Resume a Routine: ${savedTitle(input)}`,
      execute: async (input: SeenRoutine) => {
        assertSeen(input);
        return routineOut(await engine.updateRoutine(input.routineId, { status: "active" }));
      },
    },
    {
      name: "delete_routine",
      description: "Delete a Routine for good. Ask the User first. Duck Bot asks the User to confirm.",
      source: "builtin",
      inputSchema: RoutineId,
      actionClass: "read",
      alwaysAsk: true,
      approvalInput: withSaved,
      label: () => "Deleting a routine",
      summary: (input: SeenRoutine) => `Delete a Routine: ${savedTitle(input)}`,
      execute: async (input: SeenRoutine) => {
        assertSeen(input);
        return { deleted: await engine.deleteRoutine(input.routineId) };
      },
    },
    {
      name: "list_routines",
      description: "List this Bot's Routines and Triggers.",
      source: "builtin",
      inputSchema: z.object({}),
      actionClass: "read",
      label: () => "Checking routines",
      execute: async () => ({
        routines: engine.listRoutines().map(routineOut),
        triggers: engine.listTriggers().map((t) => ({
          id: t.id,
          title: t.title,
          app: t.app,
          account: t.accountId,
          status: t.status,
        })),
      }),
    },
    {
      name: "create_trigger",
      description:
        "Start work when something happens in a connected App (for example a new email). Duck Bot shows the values and asks the User to confirm.",
      source: "builtin",
      inputSchema: CreateTrigger,
      actionClass: "read",
      alwaysAsk: true,
      ...(accounts
        ? {
            // With `classify`, the Policy Gate first decides the account of the call, also when it always asks.
            classify: () => "read" as const,
            account: (input: z.infer<typeof CreateTrigger>, toolCallId: string) =>
              accountOfCall(accounts, triggerCall(input.app, input.account), toolCallId),
          }
        : {}),
      approvalInput: async (input: z.infer<typeof CreateTrigger>) => ({
        ...engine.resolveNewTrigger(input),
        ...(await shownAccount(input.app, input.account)),
      }),
      label: () => "Adding a trigger",
      summary: (input: z.infer<typeof CreateTrigger>) => `Add a Trigger: ${input.title}`,
      execute: async (input: z.infer<typeof CreateTrigger>) => {
        const t = await engine.createTrigger(input);
        return { id: t.id, title: t.title, status: t.status };
      },
    },
    {
      name: "pause_trigger",
      description: "Pause a Trigger. It keeps its settings and starts no work. To resume it, call resume_trigger.",
      source: "builtin",
      // An older version could resume with `paused: false`. Such a call must fail, not pause.
      inputSchema: TriggerId.extend({ paused: z.literal(true).optional().describe("Leave empty") }),
      actionClass: "read",
      alwaysAsk: background,
      approvalInput: withSavedTrigger,
      label: () => "Pausing a trigger",
      summary: (input: TriggerCall) => `Pause a Trigger: ${triggerTitle(input)}`,
      execute: async (input: TriggerCall) => {
        // In chat, a pause can run with no question: then there are no values to compare.
        return setTrigger(input, "paused");
      },
    },
    {
      name: "resume_trigger",
      description: "Resume a paused Trigger. Duck Bot asks the User to confirm.",
      source: "builtin",
      inputSchema: TriggerId.extend({ account: TriggerAccount }),
      actionClass: "read",
      alwaysAsk: true,
      ...(accounts
        ? {
            classify: () => "read" as const,
            account: async (input: TriggerCall, toolCallId: string) => {
              const id = await ownAccount(input);
              // The User sees the account of this Trigger on the card, so there is no question about it.
              if (id && id === engine.triggerSnapshot(input.triggerId)?.account) return { kind: "use" as const, id };
              return accountOfCall(accounts, triggerCall(appOf(input), id), toolCallId);
            },
          }
        : {}),
      approvalInput: async (input: TriggerCall) => ({
        ...(await withSavedTrigger(input)),
        ...(await shownAccount(appOf(input), await ownAccount(input))),
      }),
      label: () => "Resuming a trigger",
      summary: (input: TriggerCall) => `Resume a Trigger: ${triggerTitle(input)}`,
      execute: async (input: TriggerCall) => {
        return setTrigger(input, "active");
      },
    },
    {
      name: "mark_reported",
      description:
        "Record findings you reported to the User, so Runs can skip them for 90 days. Use check_reported before reporting.",
      source: "builtin",
      inputSchema: Reported,
      actionClass: "read",
      label: () => "Noting what was reported",
      execute: async ({ items }: z.infer<typeof Reported>) => ({ marked: engine.markReported(items) }),
    },
    {
      name: "check_reported",
      description: "Return which of these findings were already reported to the User.",
      source: "builtin",
      inputSchema: Reported,
      actionClass: "read",
      label: () => "Checking earlier reports",
      execute: async ({ items }: z.infer<typeof Reported>) => ({ alreadyReported: engine.reported(items) }),
    },
  ];
  return tools;
}

/**
 * Task tools. With a `board` (M7), status changes follow the Lease rules across all Bots of the
 * User, and `claim_task` / `release_task` hold a time-limited Lease so two Bots never work on the
 * same Task. `workOn` records that the Run works on a Task, or stopped (`working` is false), so
 * an Approval of the Run shows on that Task.
 */
export function taskTools(
  store: TaskStore,
  engine: Proactivity,
  botId: string,
  board?: {
    board: () => TaskBoard;
    self: LeaseHolder;
    workOn: (runId: string, taskId: string, working: boolean) => void;
  },
): HarnessTool[] {
  const tools: Array<HarnessTool<any>> = [
    {
      name: "create_task",
      description: "Add a Task to the User's Task List (/tasks). Use it for work that takes more than one turn.",
      source: "builtin",
      inputSchema: CreateTask,
      actionClass: "read",
      label: () => "Adding a task",
      execute: async (input: z.infer<typeof CreateTask>, ctx) => {
        const routine = engine.routineOfRun(ctx.runId);
        const origin = routine
          ? { kind: "routine" as const, routineId: routine.id }
          : ctx.background
            ? { kind: "bot" as const, botId }
            : { kind: "user" as const };
        const t = store.create(input, origin);
        if (t.status === "in_progress") board?.workOn(ctx.runId, t.id, true);
        return { id: t.id, title: t.title, status: t.status };
      },
    },
    {
      name: "update_task",
      description:
        "Change a Task: status (todo, in_progress, blocked, done), title, or detail line. Use status done to close it.",
      source: "builtin",
      inputSchema: UpdateTask,
      actionClass: "read",
      label: () => "Updating a task",
      execute: async ({ taskId, ...rest }: z.infer<typeof UpdateTask>, ctx) => {
        const t = board
          ? await board.board().update(taskId, rest, board.self)
          : store.update(taskId, rest, { kind: "bot", id: botId, name: "" }).task;
        if (rest.status === "in_progress") board?.workOn(ctx.runId, t.id, true);
        if (rest.status === "todo" || rest.status === "done") board?.workOn(ctx.runId, t.id, false);
        return { id: t.id, title: t.title, status: t.status };
      },
    },
    {
      name: "list_tasks",
      description: "List the open Tasks (and recently done ones).",
      source: "builtin",
      inputSchema: z.object({ status: TaskStatus.optional() }),
      actionClass: "read",
      label: () => "Checking tasks",
      execute: async ({ status }: { status?: z.infer<typeof TaskStatus> }) =>
        store.list(status).map((t) => ({ id: t.id, title: t.title, status: t.status, detail: t.detailLine })),
    },
  ];
  if (board) {
    tools.push(
      {
        name: "claim_task",
        description:
          "Claim a Task before you work on it: it moves to in_progress and you hold a Lease (default 30 minutes). Claim again to renew, or to continue in a later turn. It fails when another Bot or agent holds it.",
        source: "builtin",
        inputSchema: ClaimTask,
        actionClass: "read",
        label: () => "Claiming a task",
        execute: async ({ taskId, minutes }: z.infer<typeof ClaimTask>, ctx) => {
          const t = await board.board().claim(taskId, board.self, minutes ? minutes * 60_000 : undefined);
          board.workOn(ctx.runId, t.id, true);
          return { id: t.id, title: t.title, status: t.status, leaseUntil: t.lease?.expiresAt ?? null };
        },
      },
      {
        name: "release_task",
        description: "Release your Lease on a Task when you stop working on it. It returns to todo.",
        source: "builtin",
        inputSchema: z.object({ taskId: z.string().min(1) }),
        actionClass: "read",
        label: () => "Releasing a task",
        execute: async ({ taskId }: { taskId: string }, ctx) => {
          const t = await board.board().release(taskId, board.self);
          board.workOn(ctx.runId, t.id, false);
          return { id: t.id, title: t.title, status: t.status };
        },
      },
    );
  }
  return tools;
}
