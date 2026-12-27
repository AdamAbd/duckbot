import { describe, expect, it } from "vite-plus/test";
import {
  assertControlPlaneTool,
  CONTROL_PLANE_SCOPES,
  CONTROL_PLANE_TOOLS,
  parseScopes,
  toolAllowed,
  visibleTools,
} from "./control-plane";
import {
  boardColumns,
  boardLabels,
  claimTask,
  clampLeaseMs,
  DEFAULT_LEASE_MS,
  filterTasks,
  isTaskReady,
  leaseLine,
  LeaseConflictError,
  MAX_LEASE_MS,
  MIN_LEASE_MS,
  moveTask,
  releaseExpiredLease,
  releaseLease,
  TaskRuleError,
  type LeaseHolder,
  type TaskStatus,
} from "./task";

const now = new Date("2026-12-12T09:00:00Z");
const later = (ms: number) => new Date(now.getTime() + ms);
const codeBot: LeaseHolder = { kind: "bot", id: "bot_code", name: "Code Bot" };
const researchBot: LeaseHolder = { kind: "bot", id: "bot_research", name: "Research Bot" };
const agent: LeaseHolder = { kind: "agent", id: "client_cc", name: "Claude Code" };
const todo = { status: "todo" as TaskStatus, lease: null, dependsOn: [] as string[] };

describe("Lease rules (M7)", () => {
  it("clamps the Lease to 1 minute … 4 hours (default 30 minutes)", () => {
    expect(clampLeaseMs(undefined)).toBe(DEFAULT_LEASE_MS);
    expect(clampLeaseMs(5)).toBe(MIN_LEASE_MS);
    expect(clampLeaseMs(10 * MAX_LEASE_MS)).toBe(MAX_LEASE_MS);
    const claimed = claimTask(todo, agent, now, 10 * MAX_LEASE_MS);
    expect(new Date(claimed.lease.expiresAt).getTime() - now.getTime()).toBe(MAX_LEASE_MS);
  });

  it("records the holder kind and name", () => {
    const claimed = claimTask(todo, agent, now);
    expect(claimed).toMatchObject({ status: "in_progress", lease: { botId: "client_cc", holderKind: "agent" } });
    expect(claimed.lease.holderName).toBe("Claude Code");
  });

  it("refuses a second holder while the Lease is active, for Bots and agents alike", () => {
    const claimed = claimTask(todo, codeBot, now);
    expect(() => claimTask(claimed, researchBot, later(1_000))).toThrow(LeaseConflictError);
    expect(() => claimTask(claimed, agent, later(1_000))).toThrow("Task is leased by Code Bot");
  });

  it("lets the holder renew its own Lease", () => {
    const claimed = claimTask(todo, codeBot, now);
    const renewed = claimTask(claimed, codeBot, later(20 * 60_000));
    expect(new Date(renewed.lease.expiresAt).getTime()).toBe(later(50 * 60_000).getTime());
  });

  it("returns the Task to todo when the Lease expires, and frees it for others", () => {
    const claimed = claimTask(todo, codeBot, now);
    const expired = later(DEFAULT_LEASE_MS + 1);
    expect(releaseExpiredLease(claimed, later(DEFAULT_LEASE_MS - 1))).toEqual(claimed);
    expect(releaseExpiredLease(claimed, expired)).toEqual({ status: "todo", lease: null });
    expect(claimTask(claimed, researchBot, expired).lease.botId).toBe("bot_research");
    // A blocked Task with an expired Lease also returns to todo.
    expect(releaseExpiredLease({ status: "blocked", lease: claimed.lease }, expired)).toEqual({
      status: "todo",
      lease: null,
    });
    // A done Task stays done; only the stale Lease goes.
    expect(releaseExpiredLease({ status: "done", lease: claimed.lease }, expired)).toEqual({
      status: "done",
      lease: null,
    });
  });

  it("never claims a done Task", () => {
    expect(() => claimTask({ status: "done", lease: null }, codeBot, now)).toThrow(TaskRuleError);
  });

  it("releases only for the holder or the User", () => {
    const claimed = claimTask(todo, codeBot, now);
    expect(() => releaseLease(claimed, researchBot, later(1))).toThrow(LeaseConflictError);
    expect(releaseLease(claimed, codeBot, later(1))).toEqual({ status: "todo", lease: null });
    expect(releaseLease(claimed, { kind: "user" }, later(1))).toEqual({ status: "todo", lease: null });
    // A held Task that is `blocked` also goes to `todo` (owner decision of 27 December 2026).
    const blocked = { status: "blocked" as const, lease: claimed.lease };
    expect(releaseLease(blocked, codeBot, later(1))).toEqual({ status: "todo", lease: null });
    expect(releaseLease(blocked, { kind: "user" }, later(1))).toEqual({ status: "todo", lease: null });
    // Without a holder there is nothing to release.
    expect(releaseLease({ status: "blocked", lease: null }, { kind: "user" }, later(1)).status).toBe("blocked");
  });

  it("writes a plain Lease line, empty once expired", () => {
    const claimed = claimTask(todo, agent, now);
    expect(leaseLine(claimed.lease, later(1), () => "09:30")).toBe("Claude Code has it until 09:30");
    expect(leaseLine(claimed.lease, later(DEFAULT_LEASE_MS + 1), () => "x")).toBe("");
  });
});

describe("Board transitions (M7 Kanban)", () => {
  it("lets the User drag a Task to any allowed column", () => {
    const user = { kind: "user" } as const;
    expect(moveTask(todo, "in_progress", user, now)).toEqual({ status: "in_progress", lease: null });
    expect(moveTask(todo, "blocked", user, now)).toEqual({ status: "blocked", lease: null });
    expect(moveTask(todo, "done", user, now)).toEqual({ status: "done", lease: null });
    expect(() => moveTask({ ...todo, status: "done" }, "blocked", user, now)).toThrow(TaskRuleError);
    expect(moveTask({ ...todo, status: "done" }, "todo", user, now).status).toBe("todo");
  });

  it("ends the Lease when the User moves a held Task to done or back to todo", () => {
    const held = { ...claimTask(todo, codeBot, now), dependsOn: [] };
    expect(moveTask(held, "done", { kind: "user" }, later(1))).toEqual({ status: "done", lease: null });
    expect(moveTask(held, "todo", { kind: "user" }, later(1))).toEqual({ status: "todo", lease: null });
    // Blocked keeps the Lease (the holder resumes); it still expires.
    expect(moveTask(held, "blocked", { kind: "user" }, later(1)).lease?.botId).toBe("bot_code");
  });

  it("claims when a Bot or agent moves a Task to in_progress", () => {
    expect(moveTask(todo, "in_progress", agent, now).lease?.holderKind).toBe("agent");
  });

  it("refuses a Bot or agent that moves a Task another worker holds", () => {
    const held = { ...claimTask(todo, codeBot, now), dependsOn: [] };
    for (const to of ["todo", "blocked", "done", "in_progress"] as const) {
      expect(() => moveTask(held, to, agent, later(1))).toThrow(LeaseConflictError);
    }
    expect(moveTask(held, "done", codeBot, later(1))).toEqual({ status: "done", lease: null });
  });

  it("frees an expired Lease before the move", () => {
    const held = { ...claimTask(todo, codeBot, now), dependsOn: [] };
    expect(moveTask(held, "in_progress", agent, later(DEFAULT_LEASE_MS + 1)).lease?.botId).toBe("client_cc");
  });

  it("refuses a claim while dependencies are open", () => {
    const task = { ...todo, dependsOn: ["t1"] };
    expect(() => moveTask(task, "in_progress", codeBot, now, { depsMet: false })).toThrow("waits on other Tasks");
    expect(moveTask(task, "in_progress", codeBot, now, { depsMet: true }).status).toBe("in_progress");
  });

  it("knows when a Task is ready", () => {
    const deps = new Map<string, TaskStatus>([
      ["t1", "done"],
      ["t2", "in_progress"],
    ]);
    expect(isTaskReady({ ...todo, dependsOn: ["t1"] }, deps, now)).toBe(true);
    expect(isTaskReady({ ...todo, dependsOn: ["t2"] }, deps, now)).toBe(false);
    // The Task `gone` was deleted with its Bot: it can never be `done`, so it blocks nothing.
    expect(isTaskReady({ ...todo, dependsOn: ["t1", "gone"] }, deps, now)).toBe(true);
    const held = { ...claimTask(todo, codeBot, now), status: "todo" as const, dependsOn: [] };
    expect(isTaskReady(held, deps, later(1))).toBe(false);
  });

  it("groups and filters board cards by Bot, status, and label", () => {
    const tasks = [
      { id: "a", assignedBotId: "bot_code", status: "todo" as const, labels: ["web"] },
      { id: "b", assignedBotId: "bot_research", status: "done" as const, labels: ["web", "docs"] },
      { id: "c", assignedBotId: "bot_code", status: "blocked" as const, labels: [] },
    ];
    expect(boardColumns(tasks).map((c) => [c.status, c.tasks.map((t) => t.id)])).toEqual([
      ["todo", ["a"]],
      ["in_progress", []],
      ["blocked", ["c"]],
      ["done", ["b"]],
    ]);
    expect(filterTasks(tasks, { botId: "bot_code" }).map((t) => t.id)).toEqual(["a", "c"]);
    expect(filterTasks(tasks, { label: "web", status: "done" }).map((t) => t.id)).toEqual(["b"]);
    expect(boardLabels(tasks)).toEqual(["docs", "web"]);
  });
});

describe("MCP Control Plane scopes (M7)", () => {
  it("parses the scope claim", () => {
    expect([...parseScopes("tasks:read  tasks:write")]).toEqual(["tasks:read", "tasks:write"]);
    expect([...parseScopes(["channels:post", 3])]).toEqual(["channels:post"]);
    expect(parseScopes(undefined).size).toBe(0);
  });

  it("allows each tool only with its scope", () => {
    for (const tool of CONTROL_PLANE_TOOLS) {
      expect(toolAllowed(tool.name, new Set([tool.scope]))).toBe(true);
      const others = CONTROL_PLANE_SCOPES.filter((s) => s !== tool.scope);
      expect(toolAllowed(tool.name, new Set(others))).toBe(false);
    }
    expect(toolAllowed("resolve_approval", new Set(CONTROL_PLANE_SCOPES))).toBe(false);
  });

  it("shows only the tools of the granted scopes", () => {
    expect(visibleTools(new Set(["tasks:read"])).map((t) => t.name)).toEqual(["list_tasks", "get_task"]);
    expect(visibleTools(new Set()).length).toBe(0);
  });

  it("never exposes Approvals, Vault, Policy, or deletes", () => {
    for (const tool of CONTROL_PLANE_TOOLS) expect(() => assertControlPlaneTool(tool.name)).not.toThrow();
    for (const bad of ["resolve_approval", "read_secret", "vault_get", "update_policy", "delete_bot", "forget_memory"])
      expect(() => assertControlPlaneTool(bad)).toThrow();
  });
});
