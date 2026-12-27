import { z } from "zod";
import { MINUTE_MS } from "./clock";
import { IdempotencyKey } from "./collaboration";
import { Id, Timestamp } from "./ids";

export const TaskStatus = z.enum(["todo", "in_progress", "blocked", "done"]);
export type TaskStatus = z.infer<typeof TaskStatus>;

/** Kanban columns map 1:1 to Task status (Phase 2, M7). */
export const KANBAN_COLUMNS: ReadonlyArray<{ status: TaskStatus; label: string }> = [
  { status: "todo", label: "To do" },
  { status: "in_progress", label: "In progress" },
  { status: "blocked", label: "Blocked" },
  { status: "done", label: "Done" },
];

export const TaskOrigin = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("user") }),
  z.object({ kind: z.literal("routine"), routineId: Id }),
  z.object({ kind: z.literal("bot"), botId: Id }),
]);
export type TaskOrigin = z.infer<typeof TaskOrigin>;

/** Who holds a Lease: a Bot, or an external Coding Agent through the MCP Control Plane (M7). */
export const LeaseHolderKind = z.enum(["bot", "agent"]);
export type LeaseHolderKind = z.infer<typeof LeaseHolderKind>;

/**
 * Phase 2 (M7): a time-limited lock held by a Bot (or an MCP Control Plane agent) that claims a
 * Task, so two workers never work on the same Task. `botId` is the holder id (the OAuth client id
 * for an agent).
 */
export const Lease = z.object({
  botId: Id,
  holderKind: LeaseHolderKind.default("bot"),
  /** Display name of the holder, for example `Code Bot` or `Claude Code`. */
  holderName: z.string().max(80).default(""),
  acquiredAt: Timestamp,
  expiresAt: Timestamp,
});
export type Lease = z.infer<typeof Lease>;

export const DEFAULT_LEASE_MS = 30 * MINUTE_MS;
/** Lease bounds (M7): at least 1 minute, at most 4 hours. Longer work renews the Lease. */
export const MIN_LEASE_MS = MINUTE_MS;
export const MAX_LEASE_MS = 240 * MINUTE_MS;

export function clampLeaseMs(ms: number | undefined): number {
  if (ms === undefined || !Number.isFinite(ms)) return DEFAULT_LEASE_MS;
  return Math.min(MAX_LEASE_MS, Math.max(MIN_LEASE_MS, Math.round(ms)));
}

/** A Channel Thread that a Task links to for discussion (M7). */
export const TaskThreadLink = z.object({
  channelId: Id,
  channelSlug: z.string().min(1).max(64),
  threadId: Id,
});
export type TaskThreadLink = z.infer<typeof TaskThreadLink>;

export const Task = z.object({
  id: Id,
  title: z.string().min(1).max(200),
  notes: z.string().max(4000).default(""),
  status: TaskStatus,
  assignedBotId: Id,
  origin: TaskOrigin,
  dependsOn: z.array(Id).default([]),
  labels: z.array(z.string().max(40)).default([]),
  lease: Lease.nullable().default(null),
  /** Phase 2: link to a pull request or another web page. */
  link: z.url().nullable().default(null),
  /** M7: the Channel Thread where the Task is discussed. */
  thread: TaskThreadLink.nullable().default(null),
  /** Short plain detail line, for example `PR #42` or `Waiting on you`. */
  detail: z.string().max(120).default(""),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type Task = z.infer<typeof Task>;

const TRANSITIONS: Record<TaskStatus, ReadonlyArray<TaskStatus>> = {
  todo: ["in_progress", "blocked", "done"],
  in_progress: ["todo", "blocked", "done"],
  blocked: ["todo", "in_progress", "done"],
  done: ["todo"],
};

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return from === to || TRANSITIONS[from].includes(to);
}

/**
 * A Task can start only when every dependency is `done`. `statusById` must hold every Task of the
 * User: a dependency that is not in it was deleted with its Bot, and it blocks nothing.
 */
export function dependenciesMet(task: Pick<Task, "dependsOn">, statusById: ReadonlyMap<string, TaskStatus>): boolean {
  return task.dependsOn.every((id) => (statusById.get(id) ?? "done") === "done");
}

export function isLeaseActive(lease: Lease | null, now: Date): boolean {
  return lease !== null && new Date(lease.expiresAt).getTime() > now.getTime();
}

export class LeaseConflictError extends Error {
  constructor(
    holder: string,
    readonly holderName = "",
  ) {
    super(`Task is leased by ${holderName || `Bot ${holder}`}`);
    this.name = "LeaseConflictError";
  }
}

/** A Lease holder: a Bot (`kind: "bot"`) or an MCP Control Plane agent (`kind: "agent"`). */
export interface LeaseHolder {
  kind: LeaseHolderKind;
  id: string;
  name: string;
}

/** Who changes a Task: the User (board, Task detail) or a Lease holder (Bot tool, MCP tool). */
export type TaskActor = { kind: "user" } | LeaseHolder;

function holderOf(holder: string | LeaseHolder): LeaseHolder {
  return typeof holder === "string" ? { kind: "bot", id: holder, name: "" } : holder;
}

function newLease(holder: LeaseHolder, now: Date, durationMs: number): Lease {
  return {
    botId: holder.id,
    holderKind: holder.kind,
    holderName: holder.name,
    acquiredAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + clampLeaseMs(durationMs)).toISOString(),
  };
}

/** True when `lease` is active and held by someone other than `holderId`. */
export function heldByOther(lease: Lease | null, holderId: string, now: Date): boolean {
  return isLeaseActive(lease, now) && lease!.botId !== holderId;
}

/**
 * Claim a Task. Throws if another holder has an active Lease (never two workers on one Task).
 * The same holder can claim again to renew its Lease. A `done` Task cannot be claimed.
 */
export function claimTask(
  task: Pick<Task, "status" | "lease">,
  holder: string | LeaseHolder,
  now: Date,
  durationMs = DEFAULT_LEASE_MS,
): { status: TaskStatus; lease: Lease } {
  const h = holderOf(holder);
  if (heldByOther(task.lease, h.id, now)) throw new LeaseConflictError(task.lease!.botId, task.lease!.holderName);
  if (task.status === "done") throw new TaskRuleError("conflict", "A done Task cannot be claimed");
  return { status: "in_progress", lease: newLease(h, now, durationMs) };
}

/** If the Lease expires on an unfinished Task, the Task returns to `todo`. */
export function releaseExpiredLease(
  task: Pick<Task, "status" | "lease">,
  now: Date,
): {
  status: TaskStatus;
  lease: Lease | null;
} {
  if (task.lease && !isLeaseActive(task.lease, now)) {
    if (task.status !== "done") return { status: "todo", lease: null };
    return { status: task.status, lease: null };
  }
  return { status: task.status, lease: task.lease };
}

/** A broken Task rule. `code` maps to the API error code. */
export class TaskRuleError extends Error {
  constructor(
    readonly code: "conflict" | "bad_request" | "forbidden",
    message: string,
  ) {
    super(message);
    this.name = "TaskRuleError";
  }
}

/**
 * Release a Lease. Only its holder or the User can release it. The Task goes back to `todo`
 * unless it is `done`.
 */
export function releaseLease(
  task: Pick<Task, "status" | "lease">,
  actor: TaskActor,
  now: Date,
): { status: TaskStatus; lease: Lease | null } {
  const current = releaseExpiredLease(task, now);
  if (!current.lease) return current;
  if (actor.kind !== "user" && current.lease.botId !== actor.id) {
    throw new LeaseConflictError(current.lease.botId, current.lease.holderName);
  }
  return { status: current.status === "done" ? "done" : "todo", lease: null };
}

/**
 * Board transition (M7 Kanban drag, `update_task`, MCP `update_task`). Rules:
 * - Expired Leases are released first (the Task returns to `todo`).
 * - The status change must follow `canTransition`.
 * - A Bot or agent cannot move a Task that another holder leases.
 * - A Bot or agent that moves a Task to `in_progress` claims it (dependencies must be `done`).
 * - The User can always move a Task. Moving to `todo` or `done` ends any Lease.
 * - `blocked` keeps the Lease, so the holder can resume; the Lease still expires.
 */
export function moveTask(
  task: Pick<Task, "status" | "lease">,
  to: TaskStatus,
  actor: TaskActor,
  now: Date,
  options: { depsMet?: boolean; durationMs?: number } = {},
): { status: TaskStatus; lease: Lease | null } {
  const current = releaseExpiredLease(task, now);
  if (!canTransition(current.status, to)) {
    throw new TaskRuleError("conflict", `A Task cannot move from ${current.status} to ${to}`);
  }
  if (actor.kind !== "user" && heldByOther(current.lease, actor.id, now)) {
    throw new LeaseConflictError(current.lease!.botId, current.lease!.holderName);
  }
  if (to === "todo" || to === "done") return { status: to, lease: null };
  if (to === "blocked") return { status: to, lease: current.lease };
  // to === "in_progress"
  if (actor.kind === "user") return { status: to, lease: current.lease };
  if (options.depsMet === false) {
    throw new TaskRuleError("conflict", "This Task waits on other Tasks");
  }
  return claimTask({ status: current.status, lease: current.lease }, actor, now, options.durationMs);
}

/** A Task is ready when it is `todo`, every dependency is `done`, and no one holds it. */
export function isTaskReady(
  task: Pick<Task, "status" | "lease" | "dependsOn">,
  statusById: ReadonlyMap<string, TaskStatus>,
  now: Date,
): boolean {
  return task.status === "todo" && !isLeaseActive(task.lease, now) && dependenciesMet(task, statusById);
}

/** Kanban filter: assigned Bot (id), status, and label. */
export const TaskBoardFilter = z.object({
  botId: z.string().optional(),
  status: TaskStatus.optional(),
  label: z.string().max(40).optional(),
});
export type TaskBoardFilter = z.infer<typeof TaskBoardFilter>;

export function filterTasks<T extends Pick<Task, "assignedBotId" | "status" | "labels">>(
  tasks: ReadonlyArray<T>,
  filter: TaskBoardFilter,
): T[] {
  return tasks.filter(
    (t) =>
      (!filter.botId || t.assignedBotId === filter.botId) &&
      (!filter.status || t.status === filter.status) &&
      (!filter.label || t.labels.includes(filter.label)),
  );
}

/** Kanban columns with their Tasks, in column order. */
export function boardColumns<T extends Pick<Task, "status">>(
  tasks: ReadonlyArray<T>,
): Array<{ status: TaskStatus; label: string; tasks: T[] }> {
  return KANBAN_COLUMNS.map((c) => ({ ...c, tasks: tasks.filter((t) => t.status === c.status) }));
}

/** Every label used on the board, sorted, for the label filter. */
export function boardLabels(tasks: ReadonlyArray<Pick<Task, "labels">>): string[] {
  return [...new Set(tasks.flatMap((t) => t.labels))].sort();
}

/** Name of the holder for the User. */
export function leaseHolderName(lease: Lease): string {
  return lease.holderName || (lease.holderKind === "agent" ? "A coding agent" : "A Bot");
}

/** Plain Lease line for a card: `Code Bot has it until 10:32`. */
export function leaseLine(lease: Lease | null, now: Date, formatTime: (d: Date) => string): string {
  if (!isLeaseActive(lease, now)) return "";
  return `${leaseHolderName(lease!)} has it until ${formatTime(new Date(lease!.expiresAt))}`;
}

// ---------------------------------------------------------------------------------------------
// M2: Task List managed by the Chief of Staff through tools (Leases stay unused until Phase 2)
// ---------------------------------------------------------------------------------------------

export const CreateTaskInput = z.object({
  title: z.string().trim().min(1).max(200),
  notes: z.string().max(4000).optional(),
  status: TaskStatus.optional(),
  detail: z.string().max(120).optional(),
  labels: z.array(z.string().max(40)).max(10).optional(),
  dependsOn: z.array(Id).max(20).optional(),
  link: z.url().optional(),
});
export type CreateTaskInput = z.infer<typeof CreateTaskInput>;

export const UpdateTaskInput = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  notes: z.string().max(4000).optional(),
  status: TaskStatus.optional(),
  detail: z.string().max(120).optional(),
  link: z.url().nullable().optional(),
  /** M7: labels and dependencies can change from the Task detail. */
  labels: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
  dependsOn: z.array(Id).max(20).optional(),
});
export type UpdateTaskInput = z.infer<typeof UpdateTaskInput>;

/** An open Approval of a Run that works on a Task. It comes only from the saved Approval. */
export const TaskApproval = z.object({
  id: Id,
  /** The Bot that asks. It can be a different Bot than the assigned one. */
  botId: Id,
  /** The Approval is on Desk. Otherwise it is in the chat of the Bot. */
  background: z.boolean(),
});
export type TaskApproval = z.infer<typeof TaskApproval>;

/** A Task as `/tasks` shows it: the stored Task, its plain detail line, and its open Approval. */
export const TaskView = Task.extend({ detailLine: z.string(), approval: TaskApproval.optional() });
export type TaskView = z.infer<typeof TaskView>;

/** `From you`, `From Morning brief`, or the Bot's own detail line (I8). */
export function taskDetailLine(
  task: Pick<Task, "detail" | "origin" | "status">,
  names: { routine?: (id: string) => string | undefined; bot?: (id: string) => string | undefined } = {},
): string {
  if (task.detail) return task.detail;
  switch (task.origin.kind) {
    case "user":
      return "From you";
    case "routine": {
      const name = names.routine?.(task.origin.routineId);
      return name ? `From ${name}` : "From a routine";
    }
    case "bot": {
      const name = names.bot?.(task.origin.botId);
      return name ? `From ${name}` : "";
    }
  }
}

export const TasksQuery = z.object({ bot: z.string().optional(), status: TaskStatus.optional() });

// ---------------------------------------------------------------------------------------------
// M7: Kanban board and Task detail inputs (HTTP and MCP Control Plane)
// ---------------------------------------------------------------------------------------------

/** `POST /api/tasks`: the User adds a Task for one Bot from the board. */
export const NewTaskInput = CreateTaskInput.extend({ bot: z.string().trim().min(1).max(80) });
export type NewTaskInput = z.infer<typeof NewTaskInput>;

/** `POST /api/tasks/:task/move`: Kanban drag (User). */
export const MoveTaskInput = z.object({ status: TaskStatus });
export type MoveTaskInput = z.infer<typeof MoveTaskInput>;

/** `PUT /api/tasks/:task/thread`: link a Channel Thread, or start one (`threadId` empty). */
export const LinkTaskThreadInput = z.object({
  channel: z.string().trim().min(1).max(64),
  threadId: Id.optional(),
  idempotencyKey: IdempotencyKey.optional(),
});
export type LinkTaskThreadInput = z.infer<typeof LinkTaskThreadInput>;

/** Claim input of a Bot tool or an MCP tool. Minutes are clamped to the Lease bounds. */
export const ClaimTaskInput = z.object({
  taskId: Id,
  minutes: z.number().int().min(1).max(240).optional(),
});
export type ClaimTaskInput = z.infer<typeof ClaimTaskInput>;
