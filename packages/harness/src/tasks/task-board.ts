import {
  dependenciesMet,
  filterTasks,
  isTaskReady,
  type LeaseHolder,
  type TaskActor,
  type TaskApproval,
  type TaskOrigin,
  type TaskStatus,
  type TaskThreadLink,
  type TaskView,
} from "@duckbot/domain";
import { errorFields, logEvent } from "../observability/log";
import type { TaskChange } from "./task-store";

/**
 * The User's Kanban across all Bots (M7). Each Task lives in the `BotAgent` of its assigned Bot;
 * this class finds Tasks across Bots, checks dependencies across Bots, and runs the side effects
 * of a status change. Lease checks themselves always run inside the owning `BotAgent`
 * (`TaskStore`), so they stay atomic.
 *
 * Used by the Worker (`/api/tasks*`, MCP Control Plane) and by `BotAgent` (`claim_task`,
 * `release_task`, `update_task` tools and the `expireLeases` schedule).
 */

type OpenApproval = TaskApproval & { taskId: string };
type TaskSnapshot = { tasks: TaskView[]; approvals: OpenApproval[] };

export interface TaskOwner {
  /** Open Approvals of this Bot's Runs that work on a Task (of any Bot). */
  taskApprovals(): Promise<OpenApproval[]>;
  listTasks(status?: TaskStatus, includeApprovals?: boolean): Promise<TaskView[] | TaskSnapshot>;
  getTask(id: string): Promise<TaskView | null>;
  createTask(raw: unknown, origin: TaskOrigin): Promise<TaskView>;
  updateTask(
    id: string,
    raw: unknown,
    actor: TaskActor,
    options: { depsMet?: boolean },
  ): Promise<{ task: TaskView; change: TaskChange | null }>;
  claimTask(
    id: string,
    holder: LeaseHolder,
    durationMs: number | undefined,
    options: { depsMet?: boolean },
  ): Promise<{ task: TaskView; change: TaskChange | null }>;
  releaseTask(id: string, actor: TaskActor): Promise<{ task: TaskView; change: TaskChange | null }>;
  linkTaskThread(id: string, thread: TaskThreadLink | null): Promise<TaskView>;
}

export interface BoardBot {
  id: string;
  slug: string;
  name: string;
}

export interface TaskBoardPorts {
  /** Every Bot of the User (D1, scoped to the session User). */
  bots(): Promise<BoardBot[]>;
  owner(botId: string): Promise<TaskOwner>;
  /** `task-ready` Channel Trigger on the Channel of the Task's Thread. */
  taskReady(channelId: string, input: { title: string; taskId: string; threadId: string; bot: string }): Promise<void>;
  /** Clock for readiness checks (tests inject a fake one). */
  now?: () => Date;
}

export interface BoardQuery {
  bot?: string | undefined;
  status?: TaskStatus | undefined;
  label?: string | undefined;
}

export class TaskBoard {
  private botsCache: BoardBot[] | null = null;

  constructor(private readonly ports: TaskBoardPorts) {}

  private async bots(): Promise<BoardBot[]> {
    this.botsCache ??= await this.ports.bots();
    return this.botsCache;
  }

  async botBySlug(slug: string): Promise<BoardBot> {
    const bot = (await this.bots()).find((b) => b.slug === slug);
    if (!bot) throw new Error("[not_found] Bot not found");
    return bot;
  }

  /** Add the open Approval to each Task. A Bot can work on a Task of another Bot, so ask them all. */
  private async withApprovals(tasks: TaskView[]): Promise<TaskView[]> {
    if (tasks.length === 0) return tasks;
    const bots = await this.bots();
    const open = await Promise.all(bots.map(async (b) => (await this.ports.owner(b.id)).taskApprovals()));
    return this.attachApprovals(tasks, open.flat());
  }

  private attachApprovals(tasks: TaskView[], approvals: OpenApproval[]) {
    const byTask = new Map<string, TaskApproval>();
    for (const { taskId, ...approval } of approvals) if (!byTask.has(taskId)) byTask.set(taskId, approval);
    return tasks.map((t) => {
      const approval = byTask.get(t.id);
      return approval ? { ...t, approval } : t;
    });
  }

  private async withApproval(task: TaskView): Promise<TaskView> {
    return (await this.withApprovals([task]))[0]!;
  }

  /** All Tasks of all Bots (or one Bot), newest change first, filtered. */
  async list(query: BoardQuery = {}): Promise<TaskView[]> {
    const selected = query.bot ? await this.botBySlug(query.bot) : undefined;
    const bots = await this.bots();
    const results = await Promise.allSettled(
      bots.map(async ({ id }) => {
        const owner = await this.ports.owner(id);
        const result = await owner.listTasks(undefined, true);
        // Earlier Bots ignore the second argument and return only Tasks.
        const snapshot = Array.isArray(result) ? { tasks: result, approvals: await owner.taskApprovals() } : result;
        return { ...snapshot, tasks: !selected || selected.id === id ? snapshot.tasks : [] };
      }),
    );
    const available = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
    if (!available.length && results[0]?.status === "rejected") throw results[0].reason;
    return this.attachApprovals(
      this.filtered(
        available.flatMap((r) => r.tasks),
        query,
      ),
      available.flatMap((r) => r.approvals),
    );
  }

  /** One Task as the User sees it. */
  async get(taskId: string): Promise<TaskView> {
    return this.withApproval((await this.find(taskId)).task);
  }

  private async stored(query: BoardQuery = {}): Promise<TaskView[]> {
    const bots = query.bot ? [await this.botBySlug(query.bot)] : await this.bots();
    // Changes must check every dependency. A failed Bot must stop the change.
    const all = await Promise.all(
      bots.map(async (b) => {
        const result = await (await this.ports.owner(b.id)).listTasks();
        return Array.isArray(result) ? result : result.tasks;
      }),
    );
    return this.filtered(all.flat(), query);
  }

  private filtered(all: TaskView[], query: BoardQuery) {
    return filterTasks(all, {
      ...(query.status ? { status: query.status } : {}),
      ...(query.label ? { label: query.label } : {}),
    }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /** The Task with this id, from whichever Bot holds it. */
  async find(taskId: string): Promise<{ task: TaskView; bot: BoardBot; owner: TaskOwner }> {
    for (const bot of await this.bots()) {
      const owner = await this.ports.owner(bot.id);
      const task = await owner.getTask(taskId);
      if (task) return { task, bot, owner };
    }
    throw new Error("[not_found] Task not found");
  }

  private async statusById(): Promise<Map<string, TaskStatus>> {
    return new Map((await this.stored()).map((t) => [t.id, t.status]));
  }

  private async depsMet(task: TaskView): Promise<boolean> {
    if (task.dependsOn.length === 0) return true;
    return dependenciesMet(task, await this.statusById());
  }

  async create(botSlug: string, raw: unknown, origin: TaskOrigin): Promise<TaskView> {
    const bot = await this.botBySlug(botSlug);
    return (await this.ports.owner(bot.id)).createTask(raw, origin);
  }

  /** Change a Task (status moves follow the board and Lease rules for `actor`). */
  async update(taskId: string, raw: Record<string, unknown>, actor: TaskActor): Promise<TaskView> {
    const { task, owner } = await this.find(taskId);
    const depsMet = raw["status"] === "in_progress" && actor.kind !== "user" ? await this.depsMet(task) : undefined;
    const result = await owner.updateTask(taskId, raw, actor, depsMet === undefined ? {} : { depsMet });
    await this.afterChanges(result.change ? [result.change] : []);
    return this.withApproval(result.task);
  }

  move(taskId: string, status: TaskStatus, actor: TaskActor): Promise<TaskView> {
    return this.update(taskId, { status }, actor);
  }

  async claim(taskId: string, holder: LeaseHolder, durationMs?: number): Promise<TaskView> {
    const { task, owner } = await this.find(taskId);
    const result = await owner.claimTask(taskId, holder, durationMs, { depsMet: await this.depsMet(task) });
    await this.afterChanges(result.change ? [result.change] : []);
    return this.withApproval(result.task);
  }

  async release(taskId: string, actor: TaskActor): Promise<TaskView> {
    const { owner } = await this.find(taskId);
    const result = await owner.releaseTask(taskId, actor);
    await this.afterChanges(result.change ? [result.change] : []);
    return this.withApproval(result.task);
  }

  async linkThread(taskId: string, thread: TaskThreadLink | null): Promise<TaskView> {
    const { owner } = await this.find(taskId);
    return this.withApproval(await owner.linkTaskThread(taskId, thread));
  }

  /**
   * Side effects of status changes: a Task that became ready (back to `todo`, or its last
   * dependency is `done`) fires the `task-ready` Channel Trigger on its linked Thread.
   */
  async afterChanges(changes: ReadonlyArray<TaskChange>): Promise<void> {
    if (changes.length === 0) return;
    const candidates = new Map<string, TaskView>();
    for (const { task } of changes) {
      if (task.status === "todo") candidates.set(task.id, task);
    }
    const doneIds = changes.filter((c) => c.task.status === "done").map((c) => c.task.id);
    const all = await this.stored();
    if (doneIds.length > 0) {
      for (const t of all) if (t.dependsOn.some((d) => doneIds.includes(d))) candidates.set(t.id, t);
    }
    if (candidates.size === 0) return;
    const status = new Map(all.map((t) => [t.id, t.status]));
    const bots = await this.bots();
    const now = this.ports.now?.() ?? new Date();
    for (const candidate of candidates.values()) {
      const current = all.find((t) => t.id === candidate.id) ?? candidate;
      if (!current.thread || !isTaskReady(current, status, now)) continue;
      const bot = bots.find((b) => b.id === current.assignedBotId);
      await this.ports
        .taskReady(current.thread.channelId, {
          title: current.title,
          taskId: current.id,
          threadId: current.thread.threadId,
          bot: bot?.slug ?? "chief-of-staff",
        })
        .catch((error: unknown) =>
          logEvent("warn", "task.ready_failed", { taskId: current.id, ...errorFields(error) }),
        );
      logEvent("info", "task.ready", { taskId: current.id });
    }
  }
}
