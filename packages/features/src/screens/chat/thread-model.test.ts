import type { ChatMessage, TurnState } from "@duckbot/domain";
import { describe, expect, it } from "vite-plus/test";
import {
  buildThread,
  dockedDescription,
  firstNewIndex,
  lastUserMessage,
  routineDetails,
  type ThreadInput,
} from "./thread-model";

const T = (s: number) => new Date(Date.UTC(2026, 11, 11, 9, 0, s)).toISOString();

function msg(
  id: string,
  role: "user" | "assistant",
  text: string,
  runId: string | null,
  s: number,
  extra: Partial<ChatMessage> = {},
): ChatMessage {
  return {
    id,
    threadId: "main",
    role,
    parts: [{ type: "text", content: text }],
    kind: "normal",
    runId,
    delivery: "sent",
    createdAt: T(s),
    ...extra,
  };
}

function turn(runId: string, status: TurnState["status"], s: number, extra: Partial<TurnState> = {}): TurnState {
  return {
    runId,
    threadId: "main",
    origin: "user",
    status,
    step: null,
    failedSteps: 0,
    assistantMessageId: null,
    parentRunId: null,
    startedAt: T(s),
    endedAt: status === "working" || status === "waiting" ? null : T(s + 4),
    steps: [],
    ...extra,
  };
}

function step(
  id: string,
  runId: string,
  label: string,
  status: "done" | "error" | "running" | "pending" = "done",
  toolCallId: string = id,
) {
  return {
    id,
    runId,
    kind: "tool" as const,
    label,
    status,
    toolCallId,
    toolName: "x",
    actionClass: null,
    input: '{"a":1}',
    output: "ok",
    errorCode: null,
    approvalId: null,
    startedAt: T(0),
    endedAt: null,
  };
}

function input(over: Partial<ThreadInput>): ThreadInput {
  return {
    messages: [],
    turns: [],
    approvals: [],
    approvalStatus: {},
    overlay: [],
    everPersisted: new Set(),
    pending: [],
    readIds: new Set(),
    liveSecrets: {},
    mode: "simple",
    stopping: new Set(),
    runErrors: {},
    now: Date.parse(T(60)),
    ...over,
  };
}

describe("buildThread", () => {
  it("gives a User message the file states of the server", () => {
    const parts = [{ type: "text" as const, content: "hi", fileStates: { f1: "missing" as const } }];
    const [item] = buildThread(input({ messages: [msg("u1", "user", "hi", "r1", 1, { parts })] }));
    expect(item).toMatchObject({ kind: "user", fileStates: { f1: "missing" } });
  });

  it("renders a user turn, then one Bot item with trace and text", () => {
    const items = buildThread(
      input({
        messages: [msg("u1", "user", "hi", "r1", 1), msg("a1", "assistant", "Echo: hi", "r1", 3)],
        turns: [turn("r1", "done", 1, { steps: [step("s1", "r1", "Checked Gmail")] })],
      }),
    );
    expect(items.map((i) => i.kind)).toEqual(["user", "bot"]);
    const bot = items[1]!;
    if (bot.kind !== "bot") throw new Error();
    expect(bot.trace?.state).toBe("done");
    expect(bot.trace?.elapsedMs).toBe(4000);
    expect(bot.trace?.steps[0]).toEqual({ id: "s1", label: "Checked Gmail", status: "done" });
    expect(bot.after[0]).toMatchObject({ kind: "text", message: { text: "Echo: hi" } });
  });

  it("merges an Approval continuation into its parent: text, approval, then one trace and the reply", () => {
    const approval = {
      id: "ap1",
      runId: "r1",
      toolName: "echo_send",
      actionClass: "send" as const,
      summary: "Send hi",
      input: { to: "a" },
      status: "approved" as const,
      createdAt: T(2),
      expiresAt: T(99999),
    };
    const items = buildThread(
      input({
        messages: [
          msg("u1", "user", "/send a", "r1", 1),
          msg("a1", "assistant", "I'll send it once you approve.", "r1", 2),
          msg("a2", "assistant", "Done: sent", "r2", 5),
        ],
        turns: [
          turn("r1", "done", 1, { steps: [step("s1", "r1", "Sending")] }),
          turn("r2", "done", 5, { parentRunId: "r1", steps: [step("s2", "r2", "Sent")] }),
        ],
        approvals: [approval],
      }),
    );
    expect(items).toHaveLength(2);
    const bot = items[1]!;
    if (bot.kind !== "bot") throw new Error();
    expect(bot.runIds).toEqual(["r1", "r2"]);
    expect(bot.before.map((s) => s.kind)).toEqual(["text", "approval"]);
    expect(bot.trace?.steps.map((s) => s.label)).toEqual(["Sending", "Sent"]);
    expect(bot.after.map((s) => s.kind)).toEqual(["text"]);
  });

  it("an Approval continuation replaces the parent's pending tool step; a stop marks it stopped (D3)", () => {
    const run = (contStatus: TurnState["status"], contSteps: ReturnType<typeof step>[]) =>
      buildThread(
        input({
          messages: [
            msg("u1", "user", "/tool coding_agent", "r1", 1),
            ...(contStatus === "done" ? [msg("a2", "assistant", "Done", "r2", 6)] : []),
          ],
          turns: [
            turn("r1", "done", 1, { steps: [step("s1", "r1", "Running Claude Code", "pending", "call_1")] }),
            turn("r2", contStatus, 5, { parentRunId: "r1", steps: contSteps }),
          ],
        }),
      )[1] as Extract<ReturnType<typeof buildThread>[number], { kind: "bot" }>;
    const done = run("done", [step("s2", "r2", "Running Claude Code", "done", "call_1")]);
    expect(done.trace?.steps.map((s) => [s.label, s.status])).toEqual([["Running Claude Code", "done"]]);
    const stopped = run("stopped", []);
    expect(stopped.trace?.state).toBe("stopped");
    expect(stopped.trace?.steps.map((s) => s.status)).toEqual(["stopped"]);
  });

  it("hides the trace while waiting on an Approval and uses the live Approval status", () => {
    const items = buildThread(
      input({
        messages: [msg("u1", "user", "/send a", "r1", 1), msg("a1", "assistant", "Approve?", "r1", 2)],
        turns: [turn("r1", "waiting", 1, { steps: [step("s1", "r1", "Sending")] })],
        approvals: [
          {
            id: "ap1",
            runId: "r1",
            toolName: "echo_send",
            actionClass: "send",
            summary: "Send",
            input: {},
            status: "pending",
            createdAt: T(2),
            expiresAt: T(9999),
          },
        ],
        approvalStatus: { ap1: "denied" },
      }),
    );
    const bot = items[1]!;
    if (bot.kind !== "bot") throw new Error();
    expect(bot.trace).toBeNull();
    expect(bot.after[1]).toMatchObject({ kind: "approval", approval: { status: "denied" } });
  });

  it("puts a Coding Agent Run and its permission Approval under the turn that started it", () => {
    const items = buildThread(
      input({
        messages: [msg("u1", "user", "fix the tests", "r1", 1), msg("a1", "assistant", "Started.", "r1", 3)],
        // The Run starts in a continuation turn (after an Approval) that has no message of its own.
        turns: [
          turn("r1", "done", 1, { steps: [step("a", "r1", "Check files"), step("b", "r1", "Check tests")] }),
          turn("r2", "failed", 2, {
            parentRunId: "r1",
            steps: [{ ...step("c", "r2", "Running Claude Code", "error"), toolName: "coding_agent" }],
          }),
        ],
        codingRuns: [
          {
            id: "run_c1",
            turnRunId: "r2",
            agent: "claude-code",
            kind: "coding-agent",
            status: "failed",
            startedAt: T(2),
            endedAt: T(5),
            title: "Fix tests",
            threadId: "main",
            botId: "bot",
            executor: "desktop",
            desktopId: "desktop",
            computerId: null,
            authSource: "api_key",
            mode: "interactive",
            routineId: null,
            projectDir: null,
            worktree: null,
            branch: null,
            commit: null,
            pullRequestUrl: null,
            summary: null,
            exitCode: 1,
            errorCode: null,
            budgetSeconds: 60,
          },
        ],
        approvals: [
          {
            id: "ap1",
            runId: "r1",
            toolName: "coding_agent",
            actionClass: "execute",
            summary: "Claude Code: fix the tests",
            input: {},
            status: "approved",
            createdAt: T(2),
            expiresAt: T(9999),
          },
          {
            id: "ap2",
            runId: "run_c1",
            toolName: "permission",
            actionClass: "execute",
            summary: "Claude Code: Run the test suite",
            input: {},
            status: "pending",
            createdAt: T(4),
            expiresAt: T(9999),
          },
        ],
      }),
    );
    expect(items.map((i) => i.kind)).toEqual(["user", "bot"]);
    const bot = items[1]!;
    if (bot.kind !== "bot") throw new Error();
    const segs = [...bot.before, ...bot.after];
    expect(bot.trace).toBeNull();
    expect(bot.agentTrace?.run.id).toBe("run_c1");
    expect(bot.agentTrace?.steps.map((s) => s.label)).toEqual(["Check files", "Check tests"]);
    expect(segs.map((s) => s.kind)).toEqual(["text", "approval", "approval"]);
    expect(segs[2]).toMatchObject({ approval: { id: "ap2" } });
  });

  it("starts a new Bot item for a steer follow-up after the steer message", () => {
    const items = buildThread(
      input({
        messages: [
          msg("u1", "user", "/slowstep", "r1", 1),
          msg("a1", "assistant", "Done", "r1", 4),
          msg("u2", "user", "also this", "r1", 5),
          msg("a2", "assistant", "Echo: also this", "r2", 6),
        ],
        turns: [turn("r1", "done", 1), turn("r2", "done", 5, { parentRunId: "r1" })],
      }),
    );
    expect(items.map((i) => i.kind)).toEqual(["user", "bot", "user", "bot"]);
  });

  it("puts a reply read after a steer message below that message", () => {
    const items = buildThread(
      input({
        messages: [
          msg("u1", "user", "/slowstep 4", "r1", 1),
          msg("u2", "user", "also this", "r1", 2),
          msg("a1", "assistant", "Done | Read: also this", "r1", 6),
        ],
        turns: [turn("r1", "done", 1, { steps: [step("s1", "r1", "Waiting")] })],
      }),
    );
    expect(items.map((i) => i.kind)).toEqual(["user", "bot", "user", "bot"]);
    expect(items[1]).toMatchObject({ trace: { state: "done" }, after: [] });
    expect(items[3]).toMatchObject({ continuation: true, trace: null, after: [{ kind: "text" }] });
  });

  it("streams only the last bubble after a tool call", () => {
    const items = buildThread(
      input({
        messages: [msg("u1", "user", "hi", "r1", 1)],
        turns: [turn("r1", "working", 1)],
        overlay: [
          {
            id: "live",
            role: "assistant",
            runId: "r1",
            parts: [
              { type: "text", content: "Gue cek dulu." },
              { type: "tool-call", name: "get_current_model", id: "t1", arguments: "{}", state: "complete" },
              { type: "text", content: "Beres." },
            ],
          },
        ],
      }),
    );
    expect(items[1]).toMatchObject({
      kind: "bot",
      after: [
        { message: { text: "Gue cek dulu.", streaming: false } },
        { message: { text: "Beres.", streaming: true } },
      ],
    });
  });
  it("streams the live overlay, ignores retried replies, and shows optimistic messages", () => {
    const items = buildThread(
      input({
        messages: [msg("u1", "user", "hi", "r1", 1)],
        turns: [turn("r1", "working", 1)],
        overlay: [
          { id: "old", role: "assistant", parts: [{ type: "text", content: "stale" }], runId: "r0" },
          { id: "live", role: "assistant", parts: [{ type: "text", content: "Ech" }], runId: "r1" },
        ],
        everPersisted: new Set(["old"]),
        pending: [{ runId: "r9", text: "next", createdAt: Date.parse(T(30)) }],
        stopping: new Set(["r1"]),
      }),
    );
    expect(items.map((i) => i.kind)).toEqual(["user", "bot", "user"]);
    const bot = items[1]!;
    if (bot.kind !== "bot") throw new Error();
    expect(bot.after).toEqual([{ kind: "text", message: expect.objectContaining({ text: "Ech", streaming: true }) }]);
    expect(bot.trace).toMatchObject({ state: "working", label: "Stopping…" });
    expect(items[2]).toMatchObject({ pending: true, text: "next" });
    expect(lastUserMessage(items)).toBeNull();
  });

  it.each(["model_access", "model_request"])("offers provider settings for %s", (code) => {
    const items = buildThread(
      input({
        messages: [msg("u1", "user", "hi", "r1", 1)],
        turns: [turn("r1", "failed", 1)],
        runErrors: { r1: code },
      }),
    );
    expect(items[1]).toMatchObject({ kind: "bot", problem: { kind: "model" } });
  });
  it("marks a failed turn without a reply as a model-key problem when the run said so", () => {
    const items = buildThread(
      input({
        messages: [msg("u1", "user", "hi", "r1", 1)],
        turns: [turn("r1", "failed", 1)],
        runErrors: { r1: "model_key_missing" },
      }),
    );
    expect(items[1]).toMatchObject({ kind: "bot", problem: { kind: "model-key" } });
  });

  it("shows Waiting… for unread steer messages and finds the first new Bot item", () => {
    const items = buildThread(
      input({
        messages: [
          msg("u1", "user", "a", "r1", 1),
          msg("a1", "assistant", "b", "r1", 2),
          msg("u2", "user", "c", "r1", 3, { delivery: "waiting" }),
        ],
        turns: [turn("r1", "working", 1)],
      }),
    );
    expect(items.at(-1)).toMatchObject({ kind: "user", waiting: true });
    expect(firstNewIndex(items, Date.parse(T(0)))).toBe(1);
    expect(firstNewIndex(items, null)).toBe(-1);
  });

  it("filters out legacy heartbeat turns and NOTHING_TO_REPORT assistant messages", () => {
    const items = buildThread(
      input({
        messages: [
          msg("u1", "user", "hi", "r1", 1),
          msg("a1", "assistant", "Hello!", "r1", 2),
          msg("hb_msg", "assistant", "NOTHING_TO_REPORT", "hb1", 3),
          msg("hb_loud", "assistant", "Checked inbox", "hb2", 4),
          msg("legacy_ntr", "assistant", "NOTHING_TO_REPORT - all quiet", "r_watch", 5),
          msg("legacy_orphan", "assistant", "nothing_to_report", null, 6),
          msg("secret_only", "assistant", "", "r2", 7, {
            parts: [{ type: "secret-request", requestId: "sec1" }],
          }),
        ],
        turns: [
          turn("r1", "done", 1),
          turn("hb1", "done", 3, { origin: "heartbeat", steps: [step("shb1", "hb1", "Checked inbox")] }),
          turn("hb2", "working", 4, { origin: "heartbeat" }),
          turn("r_watch", "done", 5, { origin: "routine" }),
          turn("r2", "done", 7),
        ],
        overlay: [
          {
            id: "live_hb",
            role: "assistant",
            runId: "hb2",
            parts: [{ type: "text", content: "Checking…" }],
          },
        ],
      }),
    );
    expect(items.map((i) => i.id)).toEqual(["u1", "r1", "r2"]);
    expect(items[1]).toMatchObject({ kind: "bot", after: [{ kind: "text", message: { text: "Hello!" } }] });
    expect(items[2]).toMatchObject({ kind: "bot", after: [{ kind: "secret", requestId: "sec1" }] });
  });
});

describe("dockedDescription", () => {
  it("names the app when the tool belongs to one (Figma C7)", () => {
    expect(dockedDescription({ actionClass: "send", toolName: "gmail_send_email" })).toBe("Send from your Gmail.");
    expect(dockedDescription({ actionClass: "send", toolName: "echo_send" })).toBe("Send this.");
  });
});

describe("routineDetails", () => {
  const saved = {
    title: "Brief",
    prompt: "Read the page",
    schedule: "0 7 * * *",
    timezone: "Asia/Jakarta",
    execution: "cloud",
    status: "paused",
    watchUrl: "https://example.org/a",
  };

  it("shows each value of a new Routine in full", () => {
    const prompt = "word ".repeat(700);
    const watchUrl = `https://example.org/${"a".repeat(400)}`;
    expect(
      routineDetails({
        title: "Brief",
        prompt,
        schedule: "5 7 * * 1-5",
        timezone: "Asia/Jakarta",
        execution: "cloud",
        watchUrl,
      }),
    ).toEqual([
      { label: "Name", value: "Brief" },
      { label: "Instructions", value: prompt },
      { label: "Schedule", value: "Every weekday at 07:05" },
      { label: "Timezone", value: "Asia/Jakarta" },
      { label: "Only runs when this page changes", value: watchUrl },
      { label: "Runs on", value: "Cloud" },
    ]);
  });

  it("shows the saved values, and marks the changed ones", () => {
    const all = Object.fromEntries(
      routineDetails({ routineId: "rtn_1", schedule: "0 7,19 * * *", routine: saved }).map((d) => [d.label, d.value]),
    );
    expect(all).toMatchObject({
      Instructions: "Read the page",
      "New schedule": "Every day (0 7,19 * * *)",
      "Only runs when this page changes": "https://example.org/a",
    });
    expect(routineDetails({ routineId: "rtn_1", routine: saved })).toHaveLength(6);
  });
});
