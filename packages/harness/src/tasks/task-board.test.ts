import * as schema from "@duckbot/db/bot-agent";
import type { LeaseHolder, TaskThreadLink } from "@duckbot/domain";
import { describe, expect, it, vi } from "vite-plus/test";
import { testDoDb } from "../testing/do-sqlite";
import { TaskBoard, type TaskBoardPorts, type TaskOwner } from "./task-board";
import { TaskStore } from "./task-store";

/**
 * M7 Kanban and Leases on real Durable Object SQLite (node:sqlite): two Bots, each with its own
 * TaskStore (as in its own `BotAgent`), joined by a TaskBoard. A fake clock drives Lease expiry.
 */

const START = new Date("2026-12-12T09:00:00Z");
const BOTS = [
  { id: "bot_cos", slug: "chief-of-staff", name: "Chief of Staff" },
  { id: "bot_code", slug: "code-bot", name: "Code Bot" },
];
const codeBot: LeaseHolder = { kind: "bot", id: "bot_code", name: "Code Bot" };
const cos: LeaseHolder = { kind: "bot", id: "bot_cos", name: "Chief of Staff" };
const agent: LeaseHolder = { kind: "agent", id: "client_cc", name: "Claude Code" };
const thread: TaskThreadLink = { channelId: "chn_1", channelSlug: "repo-duckbot", threadId: "cthr_1" };

function setup() {
  let now = START;
  let bots = BOTS;
  const clock = { now: () => now };
  const stores = new Map(BOTS.map((b) => [b.id, new TaskStore(testDoDb(schema, schema.migrations), b.id, clock)]));
  const owner = (store: TaskStore): TaskOwner => ({
    taskApprovals: async () => [],
    listTasks: async (s) => store.list(s),
    getTask: async (id) => store.get(id),
    createTask: async (raw, origin) => store.create(raw, origin),
    updateTask: async (id, raw, actor, o) => store.update(id, raw, actor, o),
    claimTask: async (id, holder, ms, o) => store.claim(id, holder, ms, o),
    releaseTask: async (id, actor) => store.release(id, actor),
    linkTaskThread: async (id, t) => store.linkThread(id, t),
  });
  const ready: Array<{ channelId: string; taskId: string; threadId: string; bot: string }> = [];
  const ports: TaskBoardPorts = {
    bots: async () => bots,
    owner: async (botId) => owner(stores.get(botId)!),
    taskReady: async (channelId, input) => {
      ready.push({ channelId, taskId: input.taskId, threadId: input.threadId, bot: input.bot });
    },
    now: () => now,
  };
  // One request of the Worker: a new TaskBoard, as `taskBoard(userId)` makes it.
  const request = () => new TaskBoard(ports);
  const board = request();
  return {
    board,
    request,
    deleteBot: (id: string) => {
      bots = bots.filter((b) => b.id !== id);
    },
    ports,
    stores,
    ready,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}

describe("TaskBoard and Leases (M7)", () => {
  it("lists every Bot's Tasks on one board and filters by Bot, status, and label", async () => {
    const { board } = setup();
    await board.create("chief-of-staff", { title: "Draft the launch post", labels: ["launch"] }, { kind: "user" });
    await board.create("code-bot", { title: "Fix the flaky test" }, { kind: "user" });
    expect((await board.list()).map((t) => t.title).sort()).toEqual(["Draft the launch post", "Fix the flaky test"]);
    expect((await board.list({ bot: "code-bot" })).map((t) => t.assignedBotId)).toEqual(["bot_code"]);
    expect((await board.list({ label: "launch" })).map((t) => t.title)).toEqual(["Draft the launch post"]);
    expect(await board.list({ status: "done" })).toEqual([]);
  });

  it("gives exactly one Lease when many workers claim at once (zero duplicate claims)", async () => {
    const { board } = setup();
    const task = await board.create("code-bot", { title: "Ship the fix" }, { kind: "user" });
    const holders: LeaseHolder[] = Array.from({ length: 20 }, (_, i) =>
      i % 2 === 0
        ? { kind: "bot", id: `bot_${i}`, name: `Bot ${i}` }
        : { kind: "agent", id: `client_${i}`, name: `Agent ${i}` },
    );
    const results = await Promise.allSettled(holders.map((h) => board.claim(task.id, h)));
    const won = results.filter((r) => r.status === "fulfilled");
    expect(won).toHaveLength(1);
    for (const r of results.filter((x) => x.status === "rejected"))
      expect(String((r as PromiseRejectedResult).reason)).toMatch(/^Error: \[conflict\] Task is leased by /);
    const stored = (await board.find(task.id)).task;
    expect(stored.status).toBe("in_progress");
    expect(stored.lease?.botId).toBe(holders[0]!.id);
  });

  it("gives one holder when two Bots claim one Task at the same time", async () => {
    const { request } = setup();
    const task = await request().create("code-bot", { title: "Ship the fix" }, { kind: "user" });
    const results = await Promise.allSettled([request().claim(task.id, codeBot), request().claim(task.id, cos)]);
    const winner = results.findIndex((r) => r.status === "fulfilled");
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await request().find(task.id)).task.lease?.holderName).toBe([codeBot, cos][winner]!.name);
  });

  it("the User releases a held Task to todo, also when it is blocked", async () => {
    const { board } = setup();
    const task = await board.create("code-bot", { title: "Ship the fix" }, { kind: "user" });
    await board.claim(task.id, codeBot);
    expect(await board.release(task.id, { kind: "user" })).toMatchObject({ status: "todo", lease: null });
    await board.claim(task.id, codeBot);
    await board.move(task.id, "blocked", codeBot);
    expect(await board.release(task.id, { kind: "user" })).toMatchObject({ status: "todo", lease: null });
    expect((await board.claim(task.id, cos)).lease?.holderName).toBe("Chief of Staff");
  });

  it("shows an expired claim as todo to the next reader, without the scheduled sweep", async () => {
    const { board, advance } = setup();
    const task = await board.create("code-bot", { title: "Ship the fix" }, { kind: "user" });
    await board.claim(task.id, codeBot, 10 * 60_000);
    advance(10 * 60_000 - 1);
    expect((await board.find(task.id)).task).toMatchObject({ status: "in_progress", lease: { botId: "bot_code" } });
    advance(1);
    expect((await board.find(task.id)).task).toMatchObject({ status: "todo", lease: null });
  });

  it("does not wait for a Task that was deleted with its Bot", async () => {
    const { board, request, deleteBot } = setup();
    const first = await board.create("chief-of-staff", { title: "Write the spec" }, { kind: "user" });
    const claimed = await board.create("code-bot", { title: "Build it", dependsOn: [first.id] }, { kind: "user" });
    const moved = await board.create("code-bot", { title: "Test it", dependsOn: [first.id] }, { kind: "user" });
    await expect(board.claim(claimed.id, codeBot)).rejects.toThrow("waits on other Tasks");
    deleteBot("bot_cos");
    expect((await request().claim(claimed.id, codeBot)).status).toBe("in_progress");
    expect((await request().move(moved.id, "in_progress", codeBot)).status).toBe("in_progress");
  });

  it("returns the Task to todo when the Lease expires, and lets the next worker claim it", async () => {
    const { board, stores, advance } = setup();
    const task = await board.create("code-bot", { title: "Ship the fix" }, { kind: "user" });
    await board.claim(task.id, codeBot, 10 * 60_000);
    await expect(board.claim(task.id, agent)).rejects.toThrow("[conflict] Task is leased by Code Bot");
    advance(10 * 60_000 + 1);
    // The scheduled sweep (`expireLeases`) reports the Task back in todo.
    expect(
      stores
        .get("bot_code")!
        .sweep()
        .map((c) => [c.from, c.task.status]),
    ).toEqual([["in_progress", "todo"]]);
    expect((await board.claim(task.id, agent)).lease).toMatchObject({ botId: "client_cc", holderKind: "agent" });
  });

  it("renews the holder's own Lease and refuses another worker's update or release", async () => {
    const { board, advance } = setup();
    const task = await board.create("code-bot", { title: "Ship the fix" }, { kind: "user" });
    const first = await board.claim(task.id, agent, 5 * 60_000);
    advance(4 * 60_000);
    const renewed = await board.claim(task.id, agent, 5 * 60_000);
    expect(new Date(renewed.lease!.expiresAt).getTime()).toBeGreaterThan(new Date(first.lease!.expiresAt).getTime());
    await expect(board.update(task.id, { status: "done" }, codeBot)).rejects.toThrow("[conflict]");
    await expect(board.update(task.id, { detail: "PR #9" }, codeBot)).rejects.toThrow("[conflict]");
    await expect(board.release(task.id, codeBot)).rejects.toThrow("[conflict]");
    expect(
      (await board.update(task.id, { detail: "PR #9", link: "https://github.com/a/b/pull/9" }, agent)).detail,
    ).toBe("PR #9");
    expect((await board.update(task.id, { status: "done" }, agent)).lease).toBeNull();
  });

  it("lets the User drag any Task between columns, ending a Lease on todo or done", async () => {
    const { board } = setup();
    const task = await board.create("code-bot", { title: "Ship the fix" }, { kind: "user" });
    await board.claim(task.id, codeBot);
    expect((await board.move(task.id, "blocked", { kind: "user" })).lease?.botId).toBe("bot_code");
    const back = await board.move(task.id, "todo", { kind: "user" });
    expect(back).toMatchObject({ status: "todo", lease: null });
    expect((await board.move(task.id, "done", { kind: "user" })).status).toBe("done");
    await expect(board.move(task.id, "blocked", { kind: "user" })).rejects.toThrow(
      "[conflict] A Task cannot move from done to blocked",
    );
  });

  it("refuses a claim while a dependency on another Bot is open, then fires task-ready when it closes", async () => {
    const { board, ready } = setup();
    const first = await board.create("chief-of-staff", { title: "Write the spec" }, { kind: "user" });
    const second = await board.create("code-bot", { title: "Build it", dependsOn: [first.id] }, { kind: "user" });
    await board.linkThread(second.id, thread);
    await expect(board.claim(second.id, codeBot)).rejects.toThrow("[conflict] This Task waits on other Tasks");
    await expect(board.move(second.id, "in_progress", codeBot)).rejects.toThrow("waits on other Tasks");
    await board.claim(first.id, cos);
    expect(ready).toEqual([]);
    await board.update(first.id, { status: "done" }, cos);
    expect(ready).toEqual([{ channelId: "chn_1", taskId: second.id, threadId: "cthr_1", bot: "code-bot" }]);
    expect((await board.claim(second.id, codeBot)).status).toBe("in_progress");
  });

  it("fires task-ready on the linked Thread when a held Task expires back to todo", async () => {
    const { board, stores, ready, advance } = setup();
    const task = await board.create("code-bot", { title: "Ship the fix" }, { kind: "user" });
    await board.linkThread(task.id, thread);
    await board.claim(task.id, agent, 60_000);
    advance(61_000);
    await board.afterChanges(stores.get("bot_code")!.sweep());
    expect(ready.map((r) => r.taskId)).toEqual([task.id]);
  });

  it("still fires task-ready one time when the Task was read or changed before the scheduled sweep", async () => {
    const { board, stores, ready, advance } = setup();
    const store = stores.get("bot_code")!;
    const read = await board.create("code-bot", { title: "Ship the fix" }, { kind: "user" });
    const changed = await board.create("code-bot", { title: "Write the notes" }, { kind: "user" });
    for (const { id } of [read, changed]) {
      await board.linkThread(id, thread);
      await board.claim(id, agent, 60_000);
    }
    advance(61_000);
    expect((await board.list({ status: "todo" })).map((t) => t.lease)).toEqual([null, null]);
    expect((await board.get(read.id)).status).toBe("todo");
    expect(ready).toEqual([]);
    // A change of one Task reports only that Task.
    await board.update(changed.id, { detail: "PR #9" }, codeBot);
    expect(ready.map((r) => r.taskId)).toEqual([changed.id]);
    await board.afterChanges(store.sweep());
    await board.afterChanges(store.sweep());
    expect(ready.map((r) => r.taskId)).toEqual([changed.id, read.id]);
  });

  it("never fires task-ready for a Task without a Thread", async () => {
    const { board, ready } = setup();
    const task = await board.create("code-bot", { title: "Quiet task" }, { kind: "user" });
    await board.move(task.id, "blocked", { kind: "user" });
    await board.move(task.id, "todo", { kind: "user" });
    expect(ready).toEqual([]);
  });

  it("answers not_found for an unknown Task or Bot", async () => {
    const { board } = setup();
    await expect(board.find("task_nope")).rejects.toThrow("[not_found] Task not found");
    await expect(board.create("nobody", { title: "x" }, { kind: "user" })).rejects.toThrow("[not_found]");
  });
});

it("asks each Bot once and keeps the other Tasks when one Bot fails", async () => {
  const { board, ports, stores } = setup();
  const task = await board.create("code-bot", { title: "Ship" }, { kind: "user" });
  const owner = ports.owner.bind(ports);
  const approvals = vi.fn(async () => []);
  const list = vi.fn(async (id: string) => ({
    tasks: stores.get(id)!.list(),
    approvals: id === cos.id ? [{ taskId: task.id, id: "apr_1", botId: cos.id, background: true }] : [],
  }));
  ports.owner = async (id) => ({ ...(await owner(id)), taskApprovals: approvals, listTasks: () => list(id) });
  expect(await board.list()).toMatchObject([{ id: task.id, approval: { id: "apr_1" } }]);
  expect(list.mock.calls).toEqual([[cos.id], [codeBot.id]]);
  expect(approvals).not.toHaveBeenCalled();
  list.mockRejectedValueOnce(new Error("Offline"));
  expect(await board.list()).toEqual([task]);
  expect(list).toHaveBeenCalledTimes(4);
});
