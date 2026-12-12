import {
  claimTask,
  CreateTaskInput,
  isLeaseActive,
  moveTask,
  releaseExpiredLease,
  releaseLease,
  taskDetailLine,
  TaskRuleError,
  UpdateTaskInput,
  type Clock,
  type Lease,
  type LeaseHolder,
  type TaskActor,
  type TaskOrigin,
  type TaskStatus,
  type TaskThreadLink,
  type TaskView,
} from "@duckbot/domain";
import { tasks } from "@duckbot/db/bot-agent";
import { desc, eq, isNotNull } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";

/**
 * Tasks of one Bot (harness.md §4). Phase 1: the Chief of Staff creates, updates, and closes
 * Tasks through tools (`/tasks`). M7 adds the Kanban board, Task detail, and Leases.
 *
 * Lease safety: the Task row lives only in the `BotAgent` Durable Object of its assigned Bot, and
 * every Lease change below reads and writes that row synchronously (Durable Object SQLite, no
 * `await` between the check and the write). The Durable Object runs one call at a time, so two
 * claims can never both succeed. Expired Leases are released on every read (the Task returns to
 * `todo`); the Bot also schedules `expireLeases` at the next expiry so the board updates on time.
 */

type Db = DrizzleSqliteDODatabase<Record<string, unknown>>;
type Row = typeof tasks.$inferSelect;

/** A status change, for side effects (Channel `task-ready` Trigger, dependency checks). */
export interface TaskChange {
  task: TaskView;
  from: TaskStatus;
}

function coded(error: unknown): never {
  if (error instanceof TaskRuleError) throw new Error(`[${error.code}] ${error.message}`);
  if (error instanceof Error && error.name === "LeaseConflictError") throw new Error(`[conflict] ${error.message}`);
  throw error;
}

export class TaskStore {
  constructor(
    private readonly db: Db,
    private readonly botId: string,
    private readonly clock: Clock,
    private readonly routineName: (id: string) => string | undefined = () => undefined,
  ) {}

  private toView(r: Row): TaskView {
    const task = {
      id: r.id,
      title: r.title,
      notes: r.notes,
      status: r.status,
      assignedBotId: this.botId,
      origin: r.origin as TaskOrigin,
      dependsOn: (r.dependsOn as string[]) ?? [],
      labels: (r.labels as string[]) ?? [],
      lease: r.lease ? normalizeLease(r.lease as Lease) : null,
      link: r.link,
      thread: (r.thread as TaskThreadLink | null) ?? null,
      detail: r.detail,
      createdAt: new Date(r.createdAt).toISOString(),
      updatedAt: new Date(r.updatedAt).toISOString(),
    };
    return { ...task, detailLine: taskDetailLine(task, { routine: this.routineName }) };
  }

  private row(id: string): Row {
    const r = this.db.select().from(tasks).where(eq(tasks.id, id)).get();
    if (!r) throw new Error("[not_found] Task not found");
    return r;
  }

  private write(id: string, next: { status: TaskStatus; lease: Lease | null }): void {
    this.db
      .update(tasks)
      .set({ status: next.status, lease: next.lease, updatedAt: this.clock.now().getTime() })
      .where(eq(tasks.id, id))
      .run();
  }

  /** Release every expired Lease. Returns the Tasks that went back to `todo`. */
  sweep(): TaskChange[] {
    const now = this.clock.now();
    const changes: TaskChange[] = [];
    for (const r of this.db.select().from(tasks).where(isNotNull(tasks.lease)).all()) {
      const lease = r.lease as Lease | null;
      if (!lease || isLeaseActive(lease, now)) continue;
      const next = releaseExpiredLease({ status: r.status, lease }, now);
      this.write(r.id, next);
      if (next.status !== r.status) changes.push({ task: this.toView(this.row(r.id)), from: r.status });
    }
    return changes;
  }

  /** Time of the next Lease expiry (for the `expireLeases` schedule), or null. */
  nextLeaseExpiry(): Date | null {
    const now = this.clock.now();
    let next: number | null = null;
    for (const r of this.db.select({ lease: tasks.lease }).from(tasks).where(isNotNull(tasks.lease)).all()) {
      const lease = r.lease as Lease | null;
      if (!lease || !isLeaseActive(lease, now)) continue;
      const at = new Date(lease.expiresAt).getTime();
      if (next === null || at < next) next = at;
    }
    return next === null ? null : new Date(next);
  }

  list(status?: TaskStatus): TaskView[] {
    this.sweep();
    return this.db
      .select()
      .from(tasks)
      .where(status ? eq(tasks.status, status) : undefined)
      .orderBy(desc(tasks.updatedAt))
      .all()
      .map((r) => this.toView(r));
  }

  get(id: string): TaskView | null {
    this.sweep();
    const r = this.db.select().from(tasks).where(eq(tasks.id, id)).get();
    return r ? this.toView(r) : null;
  }

  create(raw: unknown, origin: TaskOrigin): TaskView {
    const input = CreateTaskInput.parse(raw);
    const now = this.clock.now().getTime();
    const row = {
      id: `task_${crypto.randomUUID()}`,
      title: input.title,
      notes: input.notes ?? "",
      status: input.status ?? "todo",
      origin,
      dependsOn: input.dependsOn ?? [],
      labels: input.labels ?? [],
      lease: null,
      link: input.link ?? null,
      thread: null,
      detail: input.detail ?? "",
      createdAt: now,
      updatedAt: now,
    };
    this.db.insert(tasks).values(row).run();
    return this.toView(this.row(row.id));
  }

  /**
   * Change a Task. A status change follows the board rules (`moveTask`): a Bot or agent cannot
   * change a Task that another worker leases, and moving to `in_progress` claims it.
   * `depsMet` comes from the caller that can see every Bot's Tasks (`TaskBoard`).
   */
  update(
    id: string,
    raw: unknown,
    actor: TaskActor = { kind: "user" },
    options: { depsMet?: boolean } = {},
  ): { task: TaskView; change: TaskChange | null } {
    const input = UpdateTaskInput.parse(raw);
    this.sweep();
    const r = this.row(id);
    const now = this.clock.now();
    let next: { status: TaskStatus; lease: Lease | null } = { status: r.status, lease: r.lease as Lease | null };
    try {
      if (input.status !== undefined) {
        next = moveTask(
          { status: r.status, lease: next.lease, dependsOn: (r.dependsOn as string[]) ?? [] },
          input.status,
          actor,
          now,
          options.depsMet === false ? { statusById: new Map() } : {},
        );
      } else if (
        actor.kind !== "user" &&
        next.lease &&
        isLeaseActive(next.lease, now) &&
        next.lease.botId !== actor.id
      ) {
        // Details of a Task held by another worker stay theirs.
        throw new TaskRuleError("conflict", `Task is leased by ${next.lease.holderName || "another worker"}`);
      }
    } catch (error) {
      coded(error);
    }
    this.db
      .update(tasks)
      .set({
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.detail !== undefined ? { detail: input.detail } : {}),
        ...(input.link !== undefined ? { link: input.link } : {}),
        ...(input.labels !== undefined ? { labels: [...new Set(input.labels)] } : {}),
        ...(input.dependsOn !== undefined ? { dependsOn: input.dependsOn.filter((d) => d !== id) } : {}),
        status: next.status,
        lease: next.lease,
        updatedAt: now.getTime(),
      })
      .where(eq(tasks.id, id))
      .run();
    const task = this.toView(this.row(id));
    return { task, change: task.status !== r.status ? { task, from: r.status } : null };
  }

  /** Claim (or renew) a Lease. Atomic inside this Durable Object. */
  claim(
    id: string,
    holder: LeaseHolder,
    durationMs?: number,
    options: { depsMet?: boolean } = {},
  ): { task: TaskView; change: TaskChange | null } {
    this.sweep();
    const r = this.row(id);
    const now = this.clock.now();
    try {
      const lease = r.lease as Lease | null;
      const renew = lease && isLeaseActive(lease, now) && lease.botId === holder.id;
      if (!renew && options.depsMet === false) throw new TaskRuleError("conflict", "This Task waits on other Tasks");
      this.write(id, claimTask({ status: r.status, lease }, holder, now, durationMs));
    } catch (error) {
      coded(error);
    }
    const task = this.toView(this.row(id));
    return { task, change: task.status !== r.status ? { task, from: r.status } : null };
  }

  /** Release a Lease (holder or User). */
  release(id: string, actor: TaskActor): { task: TaskView; change: TaskChange | null } {
    this.sweep();
    const r = this.row(id);
    try {
      this.write(id, releaseLease({ status: r.status, lease: r.lease as Lease | null }, actor, this.clock.now()));
    } catch (error) {
      coded(error);
    }
    const task = this.toView(this.row(id));
    return { task, change: task.status !== r.status ? { task, from: r.status } : null };
  }

  linkThread(id: string, thread: TaskThreadLink | null): TaskView {
    this.row(id);
    this.db.update(tasks).set({ thread, updatedAt: this.clock.now().getTime() }).where(eq(tasks.id, id)).run();
    return this.toView(this.row(id));
  }

  /** Tasks of this Bot that list `taskId` as a dependency. */
  dependents(taskId: string): TaskView[] {
    return this.list().filter((t) => t.dependsOn.includes(taskId));
  }
}

/** Phase 1 rows stored `{ botId, acquiredAt, expiresAt }` only. */
function normalizeLease(lease: Lease): Lease {
  return { ...lease, holderKind: lease.holderKind ?? "bot", holderName: lease.holderName ?? "" };
}
