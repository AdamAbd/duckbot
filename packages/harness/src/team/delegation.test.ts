import * as schema from "@duckbot/db/bot-agent";
import type { MessagePart } from "@duckbot/domain";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vite-plus/test";
import { testDoDb } from "../testing/do-sqlite";
import { Delegations, type PeerBot } from "./delegation";
import type { StartSurfaceRunInput, StartSurfaceRunResult } from "./surface";
import type { StoredSurface } from "./surface";

const peer = (id: string, slug: string, name: string, extra: Partial<PeerBot> = {}): PeerBot => ({
  id,
  slug,
  name,
  character: "research-bot",
  description: "",
  paused: false,
  ...extra,
});

const BOTS = [
  peer("bot_cos", "chief-of-staff", "Chief of Staff"),
  peer("bot_research", "research-bot", "Research Bot"),
  peer("bot_code", "code-bot", "Code Bot"),
  peer("bot_writer", "writer-bot", "Writer Bot"),
  peer("bot_paused", "paused-bot", "Paused Bot", { paused: true }),
];

function setup(
  selfId = "bot_cos",
  remote: (botId: string) => StartSurfaceRunResult["status"] = () => "started",
  stop: () => boolean | Promise<boolean> = () => true,
) {
  const db = testDoDb(schema, schema.migrations);
  const started: Array<{ botId: string; input: StartSurfaceRunInput }> = [];
  const stopped: string[] = [];
  const messages: Array<{ threadId: string; parts: MessagePart[]; runId: string }> = [];
  const d = new Delegations(db, {
    selfId,
    selfName: () => BOTS.find((b) => b.id === selfId)!.name,
    resolveBot: async (ref) => BOTS.find((b) => b.slug === ref || b.name.toLowerCase() === ref.toLowerCase()) ?? null,
    startRemote: async (botId, input) => {
      started.push({ botId, input });
      return { status: remote(botId), runId: input.runId ?? "run_x" };
    },
    stopRemote: async (_botId, runId) => {
      stopped.push(runId);
      return stop();
    },
    rootRunId: (runId) => runId,
    isStopped: (runId) => runId === "run_stopped",
    appendMessage: (threadId, parts, runId) => {
      messages.push({ threadId, parts, runId });
      return `msg_${messages.length}`;
    },
    broadcastTurn: () => undefined,
    broadcastThread: () => undefined,
    broadcastApproval: () => undefined,
    now: () => Date.now(),
  });
  /** Mark `runId` as delegated work of this Bot with the given chain. */
  const inbound = (runId: string, chain: string[]) =>
    db
      .insert(schema.surfaceRuns)
      .values({
        rootRunId: runId,
        kind: "delegation",
        targetId: "dlg",
        meta: {
          meta: { delegationId: "dlg", fromBotId: chain.at(-1)!, chain },
          systemPrompt: "",
        } satisfies StoredSurface,
        createdAt: Date.now(),
      })
      .run();
  return { d, db, started, stopped, messages, inbound };
}

describe("Delegations: guards", () => {
  it("the Chief of Staff hands a task to a specialist (hop 1) with a Handoff trace", async () => {
    const { d, db, started } = setup();
    const result = await d.delegate({
      kind: "task",
      bot: "research-bot",
      text: "Compare pricing for our top three competitors.",
      runId: "run_user",
      threadId: "default",
    });
    expect(result.status).toBe("started");
    expect(started).toHaveLength(1);
    expect(started[0]!.input.prompt).toBe("Compare pricing for our top three competitors.");
    expect(started[0]!.input.systemPrompt).toContain("Chief of Staff handed you this task");
    expect(started[0]!.input.meta).toEqual({
      delegationId: result.delegationId,
      fromBotId: "bot_cos",
      chain: ["bot_cos"],
    });
    const trace = db
      .select()
      .from(schema.turns)
      .where(eq(schema.turns.runId, `dlg_${result.delegationId}`))
      .get()!;
    expect(trace.status).toBe("working");
    expect(trace.actor).toMatchObject({ botId: "bot_research", name: "Research Bot", slug: "research-bot" });
  });

  it("the hop limit stops a delegation chain; loops and self-delegation are refused", async () => {
    // Research Bot works on delegated work from the CoS and hands on to Code Bot (hop 2).
    const research = setup("bot_research");
    research.inbound("run_r", ["bot_cos"]);
    expect(
      (await research.d.delegate({ kind: "task", bot: "code-bot", text: "x", runId: "run_r", threadId: "t" })).status,
    ).toBe("started");
    expect(research.started[0]!.input.meta.chain).toEqual(["bot_cos", "bot_research"]);
    expect(research.started[0]!.input.systemPrompt).toContain("You cannot hand this work to another Bot.");
    // Loop back to the CoS is refused.
    const loop = await research.d.delegate({
      kind: "task",
      bot: "chief-of-staff",
      text: "x",
      runId: "run_r",
      threadId: "t",
    });
    expect(loop).toMatchObject({ status: "refused" });
    expect(loop.message).toContain("would loop");

    // Code Bot (chain CoS → Research) tries a third hop: refused.
    const code = setup("bot_code");
    code.inbound("run_c", ["bot_cos", "bot_research"]);
    const third = await code.d.delegate({ kind: "task", bot: "writer-bot", text: "x", runId: "run_c", threadId: "t" });
    expect(third.status).toBe("refused");
    expect(third.message).toContain("Handoff limit reached");
    expect(code.started).toHaveLength(0);

    const self = await code.d.delegate({ kind: "task", bot: "code-bot", text: "x", runId: "run_c2", threadId: "t" });
    expect(self.message).toBe("A Bot cannot hand work to itself.");
  });

  it("at most three handoffs per turn; unknown and paused Bots are refused", async () => {
    const { d, started } = setup();
    for (const bot of ["research-bot", "code-bot", "writer-bot"]) {
      expect((await d.delegate({ kind: "message", bot, text: "hi", runId: "run_1", threadId: "t" })).status).toBe(
        "started",
      );
    }
    const fourth = await d.delegate({
      kind: "message",
      bot: "research-bot",
      text: "hi",
      runId: "run_1",
      threadId: "t",
    });
    expect(fourth.message).toContain("at most 3");
    expect((await d.delegate({ kind: "task", bot: "nobody", text: "x", runId: "run_2", threadId: "t" })).message).toBe(
      "There is no Bot named nobody.",
    );
    expect(
      (await d.delegate({ kind: "task", bot: "paused-bot", text: "x", runId: "run_2", threadId: "t" })).message,
    ).toBe("Paused Bot is paused.");
    expect(started).toHaveLength(3);
  });

  it("the receiving Bot's exhausted budget refuses the handoff and leaves no trace", async () => {
    const { d, db } = setup("bot_cos", (botId) => (botId === "bot_research" ? "run-limit" : "started"));
    const refused = await d.delegate({ kind: "task", bot: "research-bot", text: "x", runId: "run_1", threadId: "t" });
    expect(refused.message).toBe("Research Bot reached its daily Run limit.");
    expect(db.select().from(schema.turns).all()).toHaveLength(0);
    expect(db.select().from(schema.delegations).all()).toHaveLength(0);
    // Another Bot with budget left still works.
    expect((await d.delegate({ kind: "task", bot: "code-bot", text: "x", runId: "run_1", threadId: "t" })).status).toBe(
      "started",
    );
  });
});

describe("Delegations: progress, Approvals, Pause and Reassign", () => {
  it("mirrors Approvals into the originating thread and posts the result", async () => {
    const { d, db, messages } = setup();
    const { delegationId } = await d.delegate({
      kind: "task",
      bot: "research-bot",
      text: "Email Dana",
      runId: "run_1",
      threadId: "t",
    });
    const dlg = d.get(delegationId!)!;
    await d.onEvent(dlg.id, {
      type: "step",
      runId: dlg.remoteRunId!,
      botId: "bot_research",
      step: "Writing a summary",
    });
    expect(db.select().from(schema.turns).where(eq(schema.turns.runId, dlg.traceRunId)).get()!.step).toBe(
      "Writing a summary",
    );

    const waiting = {
      type: "waiting" as const,
      runId: dlg.remoteRunId!,
      botId: "bot_research",
      botSlug: "research-bot",
      text: "Ready to send.",
      approvalIds: ["apv_1"],
    };
    await d.onEvent(dlg.id, waiting);
    await d.onEvent(dlg.id, waiting); // Duplicate event: one card only.
    expect(messages).toHaveLength(1);
    expect(messages[0]!.parts).toEqual([
      { type: "text", content: "Ready to send." },
      { type: "approval", approvalId: "apv_1", bot: "research-bot" },
    ]);
    expect(d.mirroredApproval("apv_1")).toEqual({ peerBotId: "bot_research", delegationId: dlg.id });
    expect(d.get(dlg.id)!.status).toBe("waiting");

    await d.onEvent(dlg.id, {
      type: "approval",
      runId: dlg.remoteRunId!,
      botId: "bot_research",
      approvalId: "apv_1",
      status: "approved",
    });
    await d.onEvent(dlg.id, {
      type: "ended",
      runId: dlg.remoteRunId!,
      botId: "bot_research",
      status: "done",
      text: "Sent the email.",
      failedSteps: 0,
    });
    expect(messages.at(-1)!.parts).toEqual([{ type: "text", content: "Sent the email." }]);
    expect(d.get(dlg.id)!.status).toBe("done");
    const trace = db.select().from(schema.turns).where(eq(schema.turns.runId, dlg.traceRunId)).get()!;
    expect(trace.status).toBe("done");
    // Later events for an ended Handoff change nothing.
    await d.onEvent(dlg.id, {
      type: "ended",
      runId: dlg.remoteRunId!,
      botId: "bot_research",
      status: "done",
      text: "Again",
      failedSteps: 0,
    });
    expect(messages).toHaveLength(2);
  });

  it("Pause stops the remote Run; Reassign hands the same task to another Bot", async () => {
    const { d, stopped, started } = setup();
    const { delegationId } = await d.delegate({
      kind: "task",
      bot: "research-bot",
      text: "Draft the plan",
      runId: "run_1",
      threadId: "t",
    });
    const dlg = d.get(delegationId!)!;
    const reassigned = await d.reassign(dlg.id, "code-bot");
    expect(stopped).toEqual([dlg.remoteRunId]);
    expect(d.get(dlg.id)!.status).toBe("paused");
    expect(reassigned.status).toBe("started");
    expect(started.at(-1)).toMatchObject({ botId: "bot_code", input: { prompt: "Draft the plan" } });
    expect(d.list()).toHaveLength(2);
  });

  const handed = async (stop?: () => boolean | Promise<boolean>) => {
    const t = setup("bot_cos", undefined, stop);
    const input = { kind: "task" as const, bot: "research-bot", text: "Draft the plan", runId: "run_1", threadId: "t" };
    const { delegationId } = await t.d.delegate(input);
    const dlg = t.d.get(delegationId!)!;
    const ended = (status: "done" | "stopped") =>
      t.d.onEvent(dlg.id, {
        type: "ended",
        runId: dlg.remoteRunId!,
        botId: "bot_research",
        status,
        text: status === "done" ? "The plan" : "",
        failedSteps: 0,
      });
    return { ...t, dlg, ended };
  };

  it("two Reassign requests start the work one time (#49)", async () => {
    const { d, dlg, started } = await handed();
    const both = await Promise.allSettled([d.reassign(dlg.id, "code-bot"), d.reassign(dlg.id, "writer-bot")]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    await expect(d.reassign(dlg.id, "writer-bot")).rejects.toThrow("[conflict]");
    expect(started).toHaveLength(2);
  });

  it("Reassign starts nothing when the first Bot does not confirm the stop (#49)", async () => {
    const failed = await handed(() => Promise.reject(new Error("network")));
    await expect(failed.d.reassign(failed.dlg.id, "code-bot")).rejects.toThrow("network");
    expect(failed.d.get(failed.dlg.id)!.status).toBe("working");
    await expect(failed.d.pause(failed.dlg.id)).rejects.toThrow("network");
    expect(failed.started).toHaveLength(1);

    // The Bot finished, and its result is on the way.
    const finished = await handed(() => false);
    await expect(finished.d.reassign(finished.dlg.id, "code-bot")).rejects.toThrow("already ended");
    await finished.ended("done");
    expect(finished.started).toHaveLength(1);
    expect(finished.messages.at(-1)!.parts).toEqual([{ type: "text", content: "The plan" }]);
  });

  it("Reassign starts nothing when the first Bot finishes during the stop (#49)", async () => {
    let ended!: (status: "done" | "stopped") => Promise<void>;
    const t = await handed(async () => {
      await ended("done");
      return true;
    });
    ended = t.ended;
    await expect(t.d.reassign(t.dlg.id, "code-bot")).rejects.toThrow("already ended");
    expect(t.d.get(t.dlg.id)!.status).toBe("done");
    expect(t.started).toHaveLength(1);
  });

  it("the stop report of the first Bot adds no message during Pause (#49)", async () => {
    let ended!: (status: "done" | "stopped") => Promise<void>;
    const t = await handed(async () => {
      await ended("stopped");
      return true;
    });
    ended = t.ended;
    expect((await t.d.pause(t.dlg.id)).status).toBe("paused");
    expect(t.messages).toEqual([]);
  });

  it("work with a lost start answer stops, and its Handoff failed (#49)", async () => {
    const lost = () => {
      throw new Error("network");
    };
    const input = { kind: "task" as const, bot: "research-bot", text: "x", runId: "run_1", threadId: "t" };
    const stopped = setup("bot_cos", lost);
    expect(await stopped.d.delegate(input)).toMatchObject({
      status: "refused",
      message: expect.stringContaining("do not hand it to another Bot"),
    });
    expect(stopped.stopped).toHaveLength(1);
    expect(stopped.d.list()).toMatchObject([{ status: "failed" }]);
    // The Bot can still work: the User keeps the row with `Pause`.
    const unknown = setup("bot_cos", lost, () => Promise.reject(new Error("network")));
    expect(await unknown.d.delegate(input)).toMatchObject({ status: "started" });
    expect(unknown.d.list()).toMatchObject([{ status: "working" }]);
  });

  it("a stopped Run hands over no more work, and the work that it handed over stops (#49)", async () => {
    const { d, started, stopped } = setup();
    const input = { kind: "task" as const, bot: "research-bot", text: "x", threadId: "t" };
    await d.delegate({ ...input, runId: "run_1" });
    await d.delegate({ ...input, runId: "run_2" });
    await d.stopFrom("run_1");
    expect(stopped).toEqual([started[0]!.input.runId]);
    expect(
      d
        .list()
        .map((h) => h.status)
        .sort((a, b) => a.localeCompare(b)),
    ).toEqual(["paused", "working"]);
    expect(await d.delegate({ ...input, runId: "run_stopped" })).toMatchObject({ status: "refused" });
    expect(started).toHaveLength(2);
  });

  it("a Bot that cannot get the work stops nothing (#49)", async () => {
    const { d, dlg, stopped } = await handed();
    expect(await d.reassign(dlg.id, "paused-bot")).toEqual({ status: "refused", message: "Paused Bot is paused." });
    expect(await d.reassign(dlg.id, "nobody")).toMatchObject({ status: "refused" });
    await expect(d.reassign(dlg.id, "research-bot")).rejects.toThrow("already has this work");
    expect(stopped).toEqual([]);
    expect(d.get(dlg.id)!.status).toBe("working");
  });
});
