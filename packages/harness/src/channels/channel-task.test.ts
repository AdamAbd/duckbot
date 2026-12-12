import * as schema from "@duckbot/db/channel";
import type { ChannelMember, ChannelView } from "@duckbot/domain";
import { describe, expect, it } from "vite-plus/test";
import { FakeBots } from "../team/fake-bots.test-helper";
import { testDoDb } from "../testing/do-sqlite";
import { ChannelEngine } from "./channel-engine";

/** M7: Tasks link to Channel Threads (Task card) and `task-ready` wakes subscribers in that Thread. */

const CODE: ChannelMember = {
  id: "bot_code",
  slug: "code-bot",
  name: "Code Bot",
  character: "code-bot",
  description: "I fix things.",
  subscriptions: ["task-ready"],
};

function setup() {
  const db = testDoDb(schema, schema.migrations);
  let engine!: ChannelEngine;
  const bots = new FakeBots(
    () => "On it.",
    (event) => engine.botEvent(event),
  );
  engine = new ChannelEngine(db, {
    startRun: bots.startRun,
    putDesk: async () => undefined,
    changed: () => undefined,
    now: () => Date.now(),
  });
  const channel: ChannelView = {
    id: "chn_1",
    slug: "repo-duckbot",
    name: "repo-duckbot",
    description: "",
    members: [CODE],
    archived: false,
    createdAt: new Date().toISOString(),
  };
  engine.configure({ channel });
  return { engine, bots };
}

describe("Channel Task links (M7)", () => {
  it("opens a Thread about a Task with the Task card on the opening message, without waking Bots", () => {
    const { engine, bots } = setup();
    const threadId = engine.linkTask({ title: "Fix the flaky test", taskId: "task_1", bot: "code-bot" });
    const detail = engine.thread(threadId);
    expect(detail.thread.opening.markdown).toBe("Task: Fix the flaky test");
    expect(detail.thread.opening.cards).toEqual([
      { type: "task", taskId: "task_1", title: "Fix the flaky test", bot: "code-bot" },
    ]);
    expect(detail.thread.labels).toEqual({});
    expect(bots.started).toHaveLength(0);
  });

  it("adds the Task card to an existing Thread", async () => {
    const { engine } = setup();
    const threadId = await engine.postThread({ markdown: "Let's talk about tests", wake: false });
    expect(engine.linkTask({ title: "Fix it", taskId: "task_2", bot: "code-bot", threadId })).toBe(threadId);
    expect(engine.thread(threadId).replies.at(-1)?.cards[0]).toMatchObject({ type: "task", taskId: "task_2" });
    expect(() => engine.linkTask({ title: "x", taskId: "t", bot: "code-bot", threadId: "cthr_nope" })).toThrow(
      "[not_found]",
    );
  });

  it("task-ready posts into the linked Thread and wakes the subscribed Bot there", async () => {
    const { engine, bots } = setup();
    const threadId = engine.linkTask({ title: "Fix the flaky test", taskId: "task_1", bot: "code-bot" });
    expect(await engine.taskReady({ title: "Fix the flaky test", taskId: "task_1", threadId, bot: "code-bot" })).toBe(
      threadId,
    );
    expect(bots.started.map((r) => r.botId)).toEqual(["bot_code"]);
    expect(bots.started[0]!.input.prompt).toContain("A Task is ready for you.");
    await bots.drain();
    const replies = engine.thread(threadId).replies;
    expect(replies.some((p) => p.markdown === "Task ready: Fix the flaky test" && p.cards[0]?.type === "task")).toBe(
      true,
    );
    expect(replies.at(-1)?.markdown).toBe("On it.");
  });
});
