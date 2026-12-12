import {
  CodingAgent,
  describeSchedule,
  ExecutionTarget,
  ScheduleExpression,
  TaskStatus,
  type LeaseHolder,
} from "@duckbot/domain";
import { z } from "zod";
import type { TaskBoard } from "../tasks/task-board";
import type { TaskStore } from "../tasks/task-store";
import type { HarnessTool } from "../tools/types";
import type { Proactivity } from "./engine";

/**
 * Chat-only Proactivity tools (harness.md §4): Users create, edit, and pause Routines and
 * Triggers by asking a Bot in chat; `/routines` is read-only. Routine and Task tools change only
 * Duck Bot's own records (Action Class `read`, like `request_secret`). `create_trigger` changes the
 * User's App account, so it is `write` and asks for Approval.
 */

const CreateRoutine = z.object({
  title: z.string().min(1).max(120).describe("Short name, for example 'Morning brief'"),
  prompt: z.string().min(1).max(4000).describe("What to do on each Run, in plain words"),
  schedule: ScheduleExpression.describe(
    "5-field cron in the User's local time, hourly or slower. Examples: '0 7 * * *' every day 07:00, '0 8 * * 1-5' weekdays 08:00",
  ),
  timezone: z.string().optional().describe("IANA timezone. Leave empty for the User's timezone."),
  watchUrl: z.url().optional().describe("Only wake when this page changes (Watch-before-wake)"),
  execution: ExecutionTarget.optional().describe("Where it runs: cloud (default), desktop, or computer"),
  codingAgent: CodingAgent.optional().describe("Scheduled Coding Agent: claude-code, codex, or agy"),
});

const RoutineId = z.object({ routineId: z.string().min(1) });

const UpdateRoutine = RoutineId.extend({
  title: z.string().min(1).max(120).optional(),
  prompt: z.string().min(1).max(4000).optional(),
  schedule: ScheduleExpression.optional(),
  timezone: z.string().optional(),
});

const CreateTrigger = z.object({
  app: z.string().min(1).max(64).describe("Connected App, for example 'gmail' or 'github'"),
  event: z.string().min(1).max(128).describe("Composio trigger slug, for example 'GMAIL_NEW_GMAIL_MESSAGE'"),
  title: z.string().min(1).max(120).describe("Plain words, for example 'New email from Dana Lee'"),
  prompt: z.string().min(1).max(4000).describe("What to do when it happens"),
});

const TriggerId = z.object({ triggerId: z.string().min(1) });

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

export function proactivityTools(engine: Proactivity): HarnessTool[] {
  const tools: Array<HarnessTool<any>> = [
    {
      name: "create_routine",
      description:
        "Create a Routine: a task this Bot runs on a schedule in the User's timezone. Confirm the time with the User first.",
      source: "builtin",
      inputSchema: CreateRoutine,
      actionClass: "read",
      label: () => "Creating a routine",
      execute: async (input: z.infer<typeof CreateRoutine>) => routineOut(await engine.createRoutine(input)),
    },
    {
      name: "update_routine",
      description: "Change a Routine's name, instructions, schedule, or timezone.",
      source: "builtin",
      inputSchema: UpdateRoutine,
      actionClass: "read",
      label: () => "Changing a routine",
      execute: async ({ routineId, ...rest }: z.infer<typeof UpdateRoutine>) =>
        routineOut(await engine.updateRoutine(routineId, rest)),
    },
    {
      name: "pause_routine",
      description: "Pause a Routine. It keeps its settings and stops running.",
      source: "builtin",
      inputSchema: RoutineId,
      actionClass: "read",
      label: () => "Pausing a routine",
      execute: async ({ routineId }: z.infer<typeof RoutineId>) =>
        routineOut(await engine.updateRoutine(routineId, { status: "paused" })),
    },
    {
      name: "resume_routine",
      description: "Resume a paused Routine.",
      source: "builtin",
      inputSchema: RoutineId,
      actionClass: "read",
      label: () => "Resuming a routine",
      execute: async ({ routineId }: z.infer<typeof RoutineId>) =>
        routineOut(await engine.updateRoutine(routineId, { status: "active" })),
    },
    {
      name: "delete_routine",
      description: "Delete a Routine for good. Ask the User first.",
      source: "builtin",
      inputSchema: RoutineId,
      actionClass: "read",
      label: () => "Deleting a routine",
      execute: async ({ routineId }: z.infer<typeof RoutineId>) => ({ deleted: await engine.deleteRoutine(routineId) }),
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
        triggers: engine.listTriggers().map((t) => ({ id: t.id, title: t.title, app: t.app, status: t.status })),
      }),
    },
    {
      name: "create_trigger",
      description:
        "Start work when something happens in a connected App (for example a new email). This changes the User's App account, so it asks first.",
      source: "builtin",
      inputSchema: CreateTrigger,
      actionClass: "write",
      label: () => "Adding a trigger",
      summary: (input: z.infer<typeof CreateTrigger>) => `Add a Trigger: ${input.title}`,
      execute: async (input: z.infer<typeof CreateTrigger>) => {
        const t = engine.createTrigger(input);
        return { id: t.id, title: t.title, status: t.status };
      },
    },
    {
      name: "pause_trigger",
      description: "Pause or resume a Trigger.",
      source: "builtin",
      inputSchema: TriggerId.extend({ paused: z.boolean().default(true) }),
      actionClass: "read",
      label: () => "Changing a trigger",
      execute: async ({ triggerId, paused }: { triggerId: string; paused: boolean }) => {
        const t = engine.setTriggerStatus(triggerId, paused ? "paused" : "active");
        return { id: t.id, status: t.status };
      },
    },
    {
      name: "mark_reported",
      description:
        "Record findings you reported to the User, so later Runs never repeat them. Use check_reported before reporting.",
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
 * same Task.
 */
export function taskTools(
  store: TaskStore,
  engine: Proactivity,
  botId: string,
  board?: { board: () => TaskBoard; self: LeaseHolder },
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
      execute: async ({ taskId, ...rest }: z.infer<typeof UpdateTask>) => {
        const t = board
          ? await board.board().update(taskId, rest, board.self)
          : store.update(taskId, rest, { kind: "bot", id: botId, name: "" }).task;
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
          "Claim a Task before you work on it: it moves to in_progress and you hold a Lease (default 30 minutes). Claim again to renew. It fails when another Bot or agent holds it.",
        source: "builtin",
        inputSchema: ClaimTask,
        actionClass: "read",
        label: () => "Claiming a task",
        execute: async ({ taskId, minutes }: z.infer<typeof ClaimTask>) => {
          const t = await board.board().claim(taskId, board.self, minutes ? minutes * 60_000 : undefined);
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
        execute: async ({ taskId }: { taskId: string }) => {
          const t = await board.board().release(taskId, board.self);
          return { id: t.id, title: t.title, status: t.status };
        },
      },
    );
  }
  return tools;
}
