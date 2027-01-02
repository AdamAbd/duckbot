import {
  ChatMessage as ChatMessageSchema,
  userMessageId,
  type ChatMessage,
  type CodingRun,
  type TurnState,
} from "@duckbot/domain";
import type { WorkStep } from "@duckbot/domain";
import { describe, expect, it } from "vite-plus/test";
import {
  answersEmail,
  buildThread,
  firstNewIndex,
  itemOfMessage,
  lastUserMessage,
  approvalDescription,
  approvalResult,
  approvalRows,
  codingDetails,
  dockedDescription,
  emailPreview,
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
  it("shows the pictures of a turn above its text, also while it works and without text", () => {
    const pictures = [
      {
        id: "pic_1",
        state: "making" as const,
        width: 3,
        height: 2,
        vendor: "openai" as const,
        edit: false,
        message: null,
        attempt: 1,
      },
    ];
    const works = input({
      messages: [msg("u1", "user", "Draw a duck", "r1", 1)],
      turns: [turn("r1", "working", 1, { pictures })],
    });
    expect(buildThread(works)[1]).toMatchObject({ kind: "bot", after: [{ kind: "pictures", pictures }] });
    const done = input({
      messages: [...works.messages, msg("a1", "assistant", "Here it is.", "r1", 3)],
      turns: [turn("r1", "done", 1, { pictures })],
    });
    expect(buildThread(done)[1]).toMatchObject({
      after: [{ kind: "pictures" }, { kind: "text", message: { text: "Here it is." } }],
    });
    const silent = input({
      messages: [msg("a1", "assistant", "NOTHING_TO_REPORT", "r1", 3)],
      turns: [turn("r1", "done", 1, { pictures, origin: "routine" })],
    });
    expect(buildThread(silent)).toMatchObject([{ after: [{ kind: "pictures" }] }]);
  });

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

  it.each(["working", "waiting"] as const)("shows a %s Handoff as a progress row, until it ends (#49)", (status) => {
    const actor = {
      botId: "bot_2",
      slug: "research-bot",
      name: "Research Bot",
      character: "research-bot" as const,
      delegationId: "d1",
    };
    const thread = (extra: TurnState) => buildThread(input({ turns: [extra] }));
    const open = turn("dlg_d1", status, 5, { origin: "delegation", step: "Writing a summary", actor });
    expect(thread(open)).toMatchObject([
      {
        trace: null,
        handoff: { id: "d1", toBotId: "bot_2", toName: "Research Bot", step: "Writing a summary", startedAt: T(5) },
      },
    ]);
    expect(thread({ ...open, status: "stopped", endedAt: T(9) }).some((i) => i.kind === "bot" && i.handoff)).toBe(
      false,
    );
  });

  describe("steps on request", () => {
    const botItems = (over: Partial<ThreadInput>) => buildThread(input(over)).filter((i) => i.kind === "bot");
    const work = (extra: Partial<TurnState> = {}, status: TurnState["status"] = "done", reply = "Ready.") => ({
      messages: [msg("u1", "user", "hi", "r1", 1), msg("a1", "assistant", reply, "r1", 3)],
      turns: [turn("r1", status, 1, { steps: [step("s1", "r1", "Checked Gmail")], ...extra })],
    });

    it("hides the steps after a good result, also for a Routine", () => {
      expect(botItems(work())[0]).toMatchObject({ stepsOnRequest: true, stepsOf: "r1" });
      expect(botItems(work({ origin: "routine" }))[0]).toMatchObject({ stepsOnRequest: true, stepsOf: "r1" });
    });

    it.each([
      ["Advanced Mode", { ...work(), mode: "advanced" as const }],
      ["work", work({}, "working")],
      ["a stop", work({}, "stopped")],
      ["a failure after the last step", work({}, "failed")],
      ["a failed step with a good reply", work({ steps: [step("s1", "r1", "Couldn't reach Notion", "error")] })],
    ])("keeps the row in or after %s", (_name, over) => {
      const [bot] = botItems(over);
      expect(bot!.trace).not.toBeNull();
      expect(bot!.stepsOnRequest).toBe(false);
      expect(bot!.stepsOf).toBeUndefined();
    });

    it("has nothing to show for a reply without steps", () => {
      expect(botItems(work({ steps: [] }))[0]!.stepsOf).toBeUndefined();
    });

    it("hides the row of a retried Turn that lost its reply", () => {
      const { messages, turns } = work();
      const [bot] = botItems({ messages: messages.slice(0, 1), turns });
      expect(bot).toMatchObject({ stepsOnRequest: true });
      expect(bot!.stepsOf).toBeUndefined();
    });

    it("hides the row above a reply that is only a card, which has no actions", () => {
      const [bot] = botItems(work({}, "done", '```openui\nroot = Question("Which report?")\n```'));
      expect(bot).toMatchObject({ stepsOnRequest: true });
      expect(bot!.stepsOf).toBeUndefined();
    });

    it("gives the action to the reply below a steer message", () => {
      const [first, reply] = botItems({
        messages: [
          msg("u1", "user", "hi", "r1", 1),
          msg("u2", "user", "also this", null, 2),
          msg("a1", "assistant", "Read: also this", "r1", 3),
        ],
        turns: [turn("r1", "done", 1, { steps: [step("s1", "r1", "Checked Gmail")] })],
      });
      expect(first).toMatchObject({ stepsOnRequest: true });
      expect(first!.stepsOf).toBeUndefined();
      expect(reply).toMatchObject({ continuation: true, stepsOf: "r1" });
    });

    it.each([
      ["succeeded", true],
      ["running", false],
      ["failed", false],
    ] as const)("follows the Coding Agent Run: %s", (status, hidden) => {
      const run = {
        id: "c1",
        turnRunId: "r1",
        toolCallId: null,
        agent: "codex",
        title: "Fix",
        startedAt: T(2),
        status,
      };
      const [bot] = botItems({ ...work(), codingRuns: [run as unknown as CodingRun] });
      expect(bot!.agentTrace?.run.id).toBe("c1");
      expect(bot!.stepsOnRequest).toBe(hidden);
    });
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

  it("keeps the saved answer when the live status is older (#46)", () => {
    const saved = {
      id: "ap1",
      runId: "r1",
      toolName: "echo_send",
      actionClass: "send" as const,
      summary: "Send",
      input: {},
      status: "approved" as const,
      createdAt: T(2),
      expiresAt: T(59),
    };
    const items = buildThread(
      input({
        messages: [msg("u1", "user", "/send a", "r1", 1), msg("a1", "assistant", "Approve?", "r1", 2)],
        turns: [turn("r1", "done", 1)],
        approvals: [saved],
        approvalStatus: { ap1: "pending" },
      }),
    );
    expect(items[1]).toMatchObject({ after: [{ kind: "text" }, { approval: { status: "approved" } }] });
  });

  it("names the computer of a terminal command", () => {
    const terminal = { id: "run_t1", agent: null, turnRunId: "r1", toolCallId: "call_1", computerName: "Cloud box" };
    const items = buildThread(
      input({
        messages: [msg("u1", "user", "list files", "r1", 1), msg("a1", "assistant", "Done.", "r1", 3)],
        turns: [turn("r1", "done", 1, { steps: [step("s1", "r1", "Running a command", "done", "call_1")] })],
        codingRuns: [terminal as unknown as CodingRun],
      }),
    );
    expect(items[1]).toMatchObject({
      outputRuns: [terminal],
      trace: { steps: [{ label: "Running a command on Cloud box" }] },
    });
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
            toolCallId: null,
            computerName: "MacBook Pro",
            folder: "/Users/sam/Code/duckbot",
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
    expect(bot.after).toEqual([
      {
        kind: "text",
        messageId: "live",
        react: { messageId: "live" },
        message: expect.objectContaining({ text: "Ech", streaming: true }),
      },
    ]);
    expect(bot.trace).toMatchObject({ state: "working", label: "Stopping…" });
    expect(items[2]).toMatchObject({ pending: true, text: "next" });
    expect(lastUserMessage(items)).toBeNull();
  });

  it("keeps the Quote of a message, and finds the original while it is in the thread", () => {
    const quote = { messageId: "a1", author: "bot" as const, kind: "message" as const, text: "Echo: hi" };
    const u1 = msg("u1", "user", "hi", "r1", 1);
    const u2 = msg("u2", "user", "Why?", "r2", 5, { parts: [{ type: "text", content: "Why?", quote }] });
    const turns = [turn("r1", "done", 1), turn("r2", "done", 5)];
    const items = buildThread(input({ messages: [u1, msg("a1", "assistant", "Echo: hi", "r1", 2), u2], turns }));
    expect(items.map((i) => i.kind === "user" && i.quote)).toEqual([undefined, false, quote]);
    expect(itemOfMessage(items, "a1")).toBe(items[1]);
    expect(itemOfMessage(items, "u1")).toBe(items[0]);
    // `Retry` made a new reply with a new id.
    const retried = buildThread(input({ messages: [u1, msg("a2", "assistant", "Echo: hi", "r1", 2), u2], turns }));
    expect(itemOfMessage(retried, "a1")).toBeUndefined();
  });

  describe("a reply that ended, before its saved message is loaded", () => {
    const user = msg("u1", "user", "hi", "r1", 1);
    const reply = { id: "a1", role: "assistant" as const, runId: "r1", parts: [{ type: "text", content: "Echo: hi" }] };
    const texts = (over: Partial<ThreadInput>) =>
      buildThread(input({ messages: [user], turns: [turn("r1", "done", 1)], overlay: [reply], ...over })).flatMap((i) =>
        i.kind === "bot"
          ? [...i.before, ...i.after].map((s) => s.kind === "text" && [s.message.text, s.message.streaming])
          : [],
      );

    it("keeps the live reply, which no longer streams", () => {
      expect(texts({})).toEqual([["Echo: hi", false]]);
    });

    it("shows the reply one time when the saved message is there, also with a different id", () => {
      expect(texts({ messages: [user, msg("a1", "assistant", "Echo: hi", "r1", 2)] })).toEqual([["Echo: hi", false]]);
      expect(texts({ messages: [user, msg("msg_r1", "assistant", "Echo: hi", "r1", 2)] })).toEqual([
        ["Echo: hi", false],
      ]);
    });

    it("drops the reply when a newer list of messages does not have it (an old server, or a missed event)", () => {
      expect(texts({ messages: [user, msg("a2", "assistant", "Echo: again", "r2", 9)] })).toEqual([
        ["Echo: again", false],
      ]);
      expect(texts({ everPersisted: new Set(["a1"]) })).toEqual([]);
    });

    it("keeps the reply when the User sends the next message, or another Turn starts", () => {
      const next = { runId: "r2", text: "next", createdAt: Date.parse(T(9)) };
      for (const over of [
        { turns: [turn("r1", "done", 1), turn("r2", "working", 9)], pending: [next] },
        { turns: [turn("r1", "done", 1), turn("r2", "working", 9, { parentRunId: "r1" })] },
        { turns: [turn("r1", "done", 1), turn("r2", "working", 9, { origin: "routine" })] },
        // A Turn after a Secret answer has no User message and no parent.
        { turns: [turn("r1", "done", 1), turn("r2", "working", 9)] },
      ])
        expect(texts(over)).toEqual([["Echo: hi", false]]);
    });

    it.each(["stopped", "failed"] as const)("keeps the part of a reply of a %s Turn", (status) => {
      expect(texts({ turns: [turn("r1", status, 1)] })).toEqual([["Echo: hi", false]]);
    });

    it("does not show a heartbeat or NOTHING_TO_REPORT", () => {
      expect(texts({ turns: [turn("r1", "done", 1, { origin: "heartbeat" })] })).toEqual([]);
      expect(texts({ overlay: [{ ...reply, parts: [{ type: "text", content: "NOTHING_TO_REPORT" }] }] })).toEqual([]);
    });
  });

  describe("Retry and Edit show one reply, for each order of the reads", () => {
    const user = msg("u1", "user", "hi", "r1", 1);
    const older = [msg("u0", "user", "before", "r0", 0), msg("a0", "assistant", "Older", "r0", 0)];
    const oldSaved = msg("a1", "assistant", "Old", "r1", 2);
    const newSaved = msg("a2", "assistant", "New", "r2", 12);
    const live = (id: string, runId: string, content: string) => ({
      id,
      runId,
      role: "assistant" as const,
      parts: [{ type: "text", content }],
    });
    const oldLive = live("a1", "r1", "Old");
    const newLive = live("a2", "r2", "New");
    const oldTurn = turn("r1", "done", 1);
    const working = turn("r2", "working", 9);
    const done = turn("r2", "done", 9);
    const removedIds = ["a1", "r1"];
    const list = { old: [user, oldSaved], none: [user], new: [user, newSaved] };

    it.each<[string, Partial<ThreadInput> & { messages: ChatMessage[] }, string[]]>([
      ["click, no event yet", { messages: list.old, turns: [oldTurn], overlay: [oldLive] }, ["Old"]],
      ["the server refuses", { messages: list.old, turns: [oldTurn], overlay: [oldLive] }, ["Old"]],
      ["removed, old list", { messages: list.old, turns: [oldTurn], overlay: [oldLive], removedIds }, []],
      ["working, old list", { messages: list.old, turns: [oldTurn, working], overlay: [oldLive], removedIds }, []],
      [
        "streams, old list",
        { messages: list.old, turns: [oldTurn, working], overlay: [oldLive, newLive], removedIds },
        ["New"],
      ],
      [
        "streams, never loaded",
        { messages: list.none, turns: [oldTurn, working], overlay: [oldLive, newLive], removedIds },
        ["New"],
      ],
      [
        "saved, still working",
        { messages: list.new, turns: [working], overlay: [oldLive, newLive], removedIds },
        ["New"],
      ],
      [
        "done, old list",
        { messages: list.old, turns: [oldTurn, done], overlay: [oldLive, newLive], removedIds },
        ["New"],
      ],
      [
        "done, list without a reply",
        { messages: list.none, turns: [done], overlay: [oldLive, newLive], removedIds },
        ["New"],
      ],
      [
        "done, new list, old Turns",
        { messages: list.new, turns: [oldTurn, done], overlay: [oldLive, newLive], removedIds },
        ["New"],
      ],
      ["done, all loaded", { messages: list.new, turns: [done], overlay: [oldLive, newLive], removedIds }, ["New"]],
    ])("%s", (_name, over, expected) => {
      const items = buildThread(input({ ...over, messages: [...older, ...over.messages] }));
      const bots = items.filter((i) => i.kind === "bot").slice(1);
      const texts = bots.flatMap((i) => [...i.before, ...i.after].map((s) => s.kind === "text" && s.message.text));
      expect(texts).toEqual(expected);
      expect(bots.length).toBeLessThanOrEqual(1);
      expect(JSON.stringify(items)).toContain("Older");
    });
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
    expect(items[1]).toMatchObject({ kind: "bot", problem: { kind: "model-key", vendor: null } });
  });

  it("does not name the key when the server is the problem, also after a new load", () => {
    for (const [r1, problem] of [
      ["model_server", null],
      ["model_error", { code: "model_server" as const }],
    ] as const) {
      const items = buildThread(
        input({
          messages: [msg("u1", "user", "hi", "r1", 1)],
          turns: [turn("r1", "failed", 1, { problem })],
          runErrors: { r1 },
        }),
      );
      expect(items[1]).toMatchObject({
        problem: { kind: "model", description: "The server could not reach the model. Your key is not the problem." },
      });
    }
  });

  it("keeps the problem of a Turn after a new load, also below a part of the reply", () => {
    const items = buildThread(
      input({
        messages: [msg("u1", "user", "hi", "r1", 1), msg("a1", "assistant", "I started", "r1", 2)],
        turns: [turn("r1", "failed", 1, { problem: { code: "model_key", vendor: "openai" } })],
      }),
    );
    expect(items[1]).toMatchObject({ problem: { kind: "model-key", vendor: "openai" } });
  });

  it.each(["done", "failed"] as const)("names the App with an expired sign-in after a %s Turn", (status) => {
    const problem = { code: "app_sign_in" as const, app: "gmail", name: "Gmail" };
    const items = buildThread(
      input({
        messages: [msg("u1", "user", "hi", "r1", 1), msg("a1", "assistant", "I can't read it", "r1", 2)],
        // An Approval continuation ends the work that met the problem.
        turns: [turn("r1", "done", 1, { problem }), turn("r2", status, 3, { parentRunId: "r1" })],
      }),
    );
    expect(items[1]).toMatchObject({ problem: { kind: "app", app: "gmail", name: "Gmail" } });
  });

  it("names the custom MCP server that gave no result", () => {
    const more = { server: "mcp_1", name: "Records", reason: "limit" as const, resetsAt: T(9) };
    const items = buildThread(
      input({
        messages: [msg("u1", "user", "hi", "r1", 1), msg("a1", "assistant", "Later", "r1", 2)],
        turns: [turn("r1", "done", 1, { problem: { code: "mcp", ...more } })],
      }),
    );
    expect(items[1]).toMatchObject({ problem: { kind: "mcp", ...more } });
  });

  it.each(["done", "failed"] as const)("names the stopped Model of a %s Turn, and no rate limit", (status) => {
    const problem = { code: "model_stopped", vendor: "openai", model: "gpt-5", slot: "main", day: null } as const;
    const failover = { ...step("s1", "r1", "Switched to Backup Model"), kind: "failover", errorCode: "model_stopped" };
    const items = (now: typeof status | "working") =>
      buildThread(
        input({
          messages: [msg("u1", "user", "hi", "r1", 1)],
          turns: [turn("r1", now, 1, { steps: [failover as WorkStep], ...(now === "working" ? {} : { problem }) })],
          runErrors: { r1: "model_access" },
        }),
      )[1];
    expect(items(status)).toMatchObject({
      problem: {
        kind: "model-stopped",
        vendor: "openai",
        model: "gpt-5",
        slot: "main",
        day: null,
        backup: status === "done",
      },
    });
    expect(items("working")).toMatchObject({ problem: null });
  });

  it.each(["done", "failed"] as const)("tells that the Coding Agent has no computer after a %s Turn", (status) => {
    const problem = { code: "agent_computer", agent: "codex", reason: "removed" } as const;
    const items = buildThread(
      input({
        messages: [msg("u1", "user", "hi", "r1", 1)],
        turns: [turn("r1", status, 1, { problem })],
      }),
    );
    expect(items[1]).toMatchObject({
      problem: { kind: "agent-computer", agent: "codex", reason: "removed", backup: status === "done" },
    });
  });

  it.each([
    ["not-connected", null],
    ["sign-in", { kind: "mcp", reason: "sign-in" }],
  ] as const)("after a continuation that worked, the problem `%s` of the first Run is %o", (reason, shown) => {
    const problem = { code: "mcp" as const, server: "mcp_1", name: "Records", reason, resetsAt: null };
    const items = buildThread(
      input({
        messages: [msg("u1", "user", "hi", "r1", 1), msg("a1", "assistant", "Done", "r1", 2)],
        turns: [turn("r1", "done", 1, { problem }), turn("r2", "done", 3, { parentRunId: "r1" })],
      }),
    );
    const found = (items[1] as { problem?: unknown }).problem ?? null;
    if (shown) expect(found).toMatchObject(shown);
    else expect(found).toBeNull();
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
    expect(dockedDescription({ actionClass: "send", toolName: "gmail_send_email", input: {} })).toBe(
      "Send from your Gmail.",
    );
    expect(dockedDescription({ actionClass: "send", toolName: "echo_send", input: {} })).toBe("Send this.");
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
    expect(routineDetails({ routineId: "rtn_1", routine: saved })).toHaveLength(8);
  });
});

describe("Trigger Approval (#120)", () => {
  const created = {
    app: "github",
    event: "GITHUB_ISSUE_ADDED",
    title: "New issue",
    prompt: `${"Read the issue. ".repeat(200)}Then ask\u202eme`,
    debounceMs: 60_000,
  };
  const create = { toolName: "create_trigger", actionClass: "read" as const, input: created };

  it("shows the App, the event, the Bot, and what the Bot does, in full", () => {
    expect(approvalRows(create, "Chief of Staff")).toEqual([
      { label: "Name", value: "New issue" },
      { label: "App", value: "GitHub" },
      { label: "Event", value: "GITHUB_ISSUE_ADDED" },
      { label: "Bot", value: "Chief of Staff" },
      { label: "What the Bot does", value: created.prompt.replace("\u202e", "\\u{202e}") },
      { label: "Starts at most", value: "Once each minute" },
    ]);
    expect(approvalDescription("Chief of Staff", create)).toBe(
      "Chief of Staff wants to start work when this happens in GitHub.",
    );
  });

  it("shows the saved values of a resume, and a value with no label of its own", () => {
    const input = { triggerId: "trg_1", trigger: { ...created, status: "paused", target: "main" } };
    const rows = approvalRows({ toolName: "resume_trigger", input }, "Code Bot").map((r) => r.label);
    expect(rows).toEqual([
      "Name",
      "App",
      "Event",
      "Bot",
      "What the Bot does",
      "Starts at most",
      "Status now",
      "Target",
    ]);
  });

  it("shows the account by its name and address, and not its ID (#235)", () => {
    const accountOf = { app: "GitHub", name: "Work", identity: "alex@example.com" };
    const input = { ...created, account: "acc_1", accountOf };
    const rows = approvalRows({ ...create, input }, "Chief of Staff");
    expect(rows).toContainEqual({ label: "Account", value: "Work · alex@example.com" });
    expect(JSON.stringify(rows)).not.toContain("acc_1");
    expect(approvalDescription("Chief of Staff", { ...create, input })).toBe(
      "Chief of Staff wants to start work when this happens in GitHub.",
    );
    const resume = {
      triggerId: "trg_1",
      trigger: { ...created, status: "paused", account: "acc_1" },
      account: "acc_1",
    };
    const saved = approvalRows({ toolName: "resume_trigger", input: { ...resume, accountOf } }, "Chief of Staff");
    expect(saved.filter((r) => r.label === "Account")).toHaveLength(1);
    expect(JSON.stringify(saved)).not.toContain("acc_1");
  });

  it("has no values on the docked card, and says that nothing changed", () => {
    for (const toolName of ["create_trigger", "pause_trigger", "resume_trigger"])
      expect(dockedDescription({ ...create, toolName })).toBe("Open the card to see all values.");
    expect(approvalResult({ ...create, status: "denied", summary: "Add a Trigger: New issue" })).toBe(
      "You denied · Nothing changed",
    );
  });
});

describe("Coding Agent Approval", () => {
  const command = `echo ${"long ".repeat(1200)}&& echo the-end`;
  const place = {
    agent: "claude-code",
    computer: "MacBook Pro",
    folder: "/Users/sam/Code/duckbot",
    branch: { kind: "name", name: "duckbot/run_1" },
    account: "local_login",
  };
  const approval = (input: unknown) => ({ toolName: "coding_agent", actionClass: "execute" as const, input });
  const rows = (input: unknown) => Object.fromEntries(codingDetails(approval(input)).map((d) => [d.label, d.value]));

  it("shows the full command, computer, folder, branch and account", () => {
    const a = approval({ tool: "Bash", detail: command, complete: true, place });
    expect(codingDetails(a)).toEqual([
      { label: "Command", value: command, code: true },
      { label: "Length", value: "6,020 characters" },
      { label: "Computer", value: "MacBook Pro" },
      { label: "Run folder", value: "/Users/sam/Code/duckbot" },
      { label: "Branch", value: "duckbot/run_1" },
      { label: "Account", value: "Your Claude Code sign-in on this computer" },
    ]);
    expect(approvalDescription("Chief", a)).toBe("Claude Code wants to run this command on MacBook Pro.");
    expect(dockedDescription(a)).toBe("Open the card to see all values.");
  });

  it("says which values are not known", () => {
    expect(rows({ tool: "Bash", detail: "pnpm test" })).toEqual({
      Command: "pnpm test",
      "Rest of the command": "Not known",
      Computer: "Not known",
      "Run folder": "Not known",
      Branch: "Not known",
      Account: "Not known",
    });
    expect(rows({ tool: "edit", complete: false, place }).Request).toBe("Not known");
  });

  it("shows each other value of the call, and the folder of the command", () => {
    const values = { content: "line 1\nline 2", Computer: "Fake PC", flags: { force: true } };
    const shown = rows({
      tool: "Write",
      detail: "a.ts",
      values,
      complete: true,
      place: { ...place, actionFolder: "@bot/sub" },
    });
    expect(shown).toMatchObject({
      Request: "a.ts",
      "Input content": "line 1\nline 2",
      "Input Computer": "Fake PC",
      Computer: "MacBook Pro",
      "Request folder": "Private folder of this Bot/sub",
    });
    expect(shown["Input flags"]).toContain('"force": true');
  });

  it("shows where a new Run will start", () => {
    const input = {
      agent: "claude-code",
      task: "Fix it",
      readOnly: true,
      place: { ...place, folder: "@bot", branch: { kind: "new" } },
    };
    expect(approvalDescription("Chief", approval(input))).toBe("Chief wants to start Claude Code on MacBook Pro.");
    expect(rows(input)).toMatchObject({
      Task: "Fix it",
      Access: "Read only",
      Folder: "Private folder of this Bot",
      Branch: "A new branch for this Run",
    });
  });

  it("shows hidden characters, and never shows an account value that is not in the list", () => {
    const text = "echo safe\u202e\u200b\r\nrm x";
    const shown = rows({ tool: "Bash", detail: text, complete: true, place: { ...place, account: "sk-ant-canary" } });
    expect(shown.Command).toBe("echo safe\\u{202e}\\u{200b}\\u{d}\nrm x");
    expect(JSON.stringify(shown)).not.toContain("canary");
  });
});

describe("One presenter for chat and Desk (#55)", () => {
  it("shows every field in full, also empty ones", () => {
    const long = "x".repeat(5000);
    const input = {
      to: "a@b.c",
      emailThreadId: "t1",
      start_time: "09:00",
      note: "",
      cc: null,
      count: 0,
      long,
      tags: ["a"],
    };
    expect(approvalRows({ toolName: "calendar_create", input }, "Bot")).toEqual([
      { label: "To", value: "a@b.c" },
      { label: "Reply in email thread", value: "t1" },
      { label: "Start time", value: "09:00" },
      { label: "Note", value: "Empty" },
      { label: "Cc", value: "None" },
      { label: "Count", value: "0" },
      { label: "Long", value: long },
      { label: "Tags", value: '[\n  "a"\n]', code: true },
    ]);
  });

  it("shows an App tool with its App, its action, and each value", () => {
    const input = { slug: "GMAIL_SEND_EMAIL", arguments: { recipient_email: "a@b.c", subject: "Hi", is_html: false } };
    const a = { toolName: "use_app_tool_with_approval", actionClass: "send" as const, input };
    expect(approvalRows(a, "Bot")).toEqual([
      { label: "App", value: "Gmail" },
      { label: "Action", value: "Send email" },
      { label: "To", value: "a@b.c" },
      { label: "Subject", value: "Hi" },
      { label: "Is html", value: "false" },
    ]);
    expect(approvalDescription("Chief", a)).toBe("Chief wants to send this from your Gmail.");
    // No two values with one label, and an unknown App tool hides nothing.
    const other = { slug: "ACME_DO", arguments: { to: "x", recipient: "y" }, extra: 1 };
    expect(approvalRows({ ...a, input: other }, "Bot").map((r) => `${r.label}: ${r.value}`)).toEqual([
      "App: Acme",
      "Action: Do",
      "To: x",
      "Recipient: y",
      "Extra: 1",
    ]);
  });

  it("shows an MCP tool with its server, its real name, and each value", () => {
    const input = {
      tool: "mcp_notes_save",
      server: "Notes",
      name: "save\u202e",
      arguments: { text: "Hi", server: "Other" },
    };
    expect(approvalRows({ toolName: "use_mcp_tool", input }, "Bot")).toEqual([
      { label: "Server", value: "Notes" },
      { label: "Tool", value: "save\\u{202e}" },
      { label: "Text", value: "Hi" },
      { label: "Input server", value: "Other" },
    ]);
  });

  it("identifies the Bot address in an email Approval", () => {
    expect(
      approvalDescription("Chief", {
        actionClass: "send",
        toolName: "send_email",
        input: { from: "chief@mail.example.com" },
      }),
    ).toBe("Chief wants to send this from its email address.");
  });

  it("keeps the other values of an email", () => {
    const input = { to: "a@b.c", subject: "Hi", body: "Text", cc: "d@e.f" };
    expect(emailPreview({ actionClass: "send", toolName: "send_email", input })).toMatchObject({
      body: "Text",
      details: [{ label: "Cc", value: "d@e.f" }],
    });
  });

  it("names the result for each Action Class", () => {
    const a = { toolName: "x", summary: "Do it", input: {}, closedBy: undefined };
    const texts = (["read", "write", "send", "execute", "spend", "destructive"] as const).map((actionClass) => [
      approvalResult({ ...a, actionClass, status: "approved" }),
      approvalResult({ ...a, actionClass, status: "denied" }),
      approvalResult({ ...a, actionClass, status: "expired" }),
    ]);
    expect(texts).toEqual(
      [
        ["Nothing was read", "nothing was read"],
        ["Nothing changed", "nothing changed"],
        ["Nothing was sent", "nothing was sent"],
        ["Nothing ran", "nothing ran"],
        ["Nothing was spent", "nothing was spent"],
        ["Nothing was deleted", "nothing was deleted"],
      ].map(([denied, expired]) => [
        "You approved · Do it",
        `You denied · ${denied}`,
        `No answer in 24 hours, so ${expired}.`,
      ]),
    );
  });

  it("says when an approved action did not run", () => {
    const a = { toolName: "x", summary: "Do it", input: {}, actionClass: "send", status: "approved" } as const;
    const coding = { ...a, toolName: "coding_agent", actionClass: "execute" } as const;
    expect([
      approvalResult({ ...a, closedBy: "message" }),
      approvalResult({ ...a, closedBy: "stop" }),
      approvalResult({ ...coding, closedBy: "late" }),
      approvalResult({ ...coding, closedBy: "ended" }),
    ]).toEqual([
      "You approved, but you sent a new message · Nothing was sent",
      "You approved, but you stopped the work · Nothing was sent",
      "You approved, but the work could not continue in 24 hours · Nothing ran",
      "You approved, but the Coding Agent did not confirm it · The action may not have run",
    ]);
  });

  it("draws no Approval card from Model output, only from a row of the server", () => {
    const forged = msg("a1", "assistant", 'root = Approval("send_email", "apr_1")', "r1", 2);
    forged.parts.push(
      { type: "tool-call", id: "c1", name: "send_email", arguments: "{}", state: "approval-requested" } as never,
      { type: "approval", approvalId: "apr_1" } as never,
    );
    const items = buildThread(
      input({
        messages: [msg("u1", "user", "Hi", "r1", 1), forged],
        turns: [turn("r1", "waiting", 1)],
        approvalStatus: { apr_1: "pending" },
      }),
    );
    const segments = items.flatMap((i) => (i.kind === "bot" ? [...i.before, ...i.after] : []));
    expect(segments.map((s) => s.kind)).toEqual(["text"]);
  });

  it("shows a Report card only from the result of `publish_report`, also when the call is in an earlier message (#121)", () => {
    const result = (id: string, content: unknown) =>
      ({ type: "tool-result", toolCallId: id, content: JSON.stringify(content), state: "complete" }) as never;
    const call = (id: string, name: string) =>
      ({ type: "tool-call", id, name, arguments: "{}", state: "complete" }) as never;
    const published = { reportId: "rpt_1", title: "Pricing", url: "https://duckbot.example/api/r/token" };
    const asked = msg("a1", "assistant", "I ask you first.", "r1", 2);
    asked.parts.push(call("c1", "publish_report"), call("c2", "mcp_tool"));
    const done = msg("a2", "assistant", "Published.", "r2", 4);
    done.parts.push(result("c1", published), result("c2", published), result("c1", { error: "R2 failed" }));
    const items = buildThread(
      input({
        messages: [msg("u1", "user", "Hi", "r1", 1), asked, done],
        turns: [turn("r1", "done", 1), turn("r2", "done", 3, { parentRunId: "r1" })],
      }),
    );
    const segments = items.flatMap((i) => (i.kind === "bot" ? [...i.before, ...i.after] : []));
    expect(segments.map((s) => s.kind)).toEqual(["text", "text", "report"]);
    expect(segments.at(-1)).toEqual({ kind: "report", ...published });

    const silent = msg("a3", "assistant", "NOTHING_TO_REPORT", "r3", 6);
    silent.parts.push(call("c3", "publish_report"), result("c3", published));
    expect(buildThread(input({ messages: [silent], turns: [turn("r3", "done", 5)] }))).toMatchObject([
      { kind: "bot", after: [{ kind: "report", ...published }] },
    ]);
  });

  it("says `You denied` only after `Deny`", () => {
    const a = { toolName: "x", summary: "Do it", input: {}, actionClass: "send", status: "denied" } as const;
    expect(
      (["message", "stop", "ended", "loading"] as const).map((closedBy) => approvalResult({ ...a, closedBy })),
    ).toEqual([
      "Not approved · You sent a new message",
      "Not approved · You stopped the work",
      "Not approved · The work ended",
      "Not approved",
    ]);
  });
});

describe("incoming email (#67)", () => {
  const email = { name: null, from: "pa@example.com", to: "b.a@x.test", subject: "Hi", text: "Hi", cut: false };
  const mail = (id: string, runId: string | null, s: number, value: unknown = email) =>
    ChatMessageSchema.parse({
      ...msg(id, "user", "Email from pa@example.com\nSubject: Hi\n\nHi", runId, s),
      parts: [{ type: "text", content: "Email from pa@example.com\nSubject: Hi\n\nHi", email: value }],
    });

  it("puts the answer and its Approval after the card, and offers no Edit or Retry", () => {
    const items = buildThread(
      input({
        messages: [mail("e1", "r1", 1), msg("a1", "assistant", "I wrote an answer.", "r1", 2)],
        turns: [turn("r1", "waiting", 1, { origin: "email" })],
        approvals: [
          {
            id: "apr_1",
            runId: "r1",
            toolName: "send_email",
            actionClass: "send",
            summary: "Send email to pa@example.com",
            input: {},
            status: "pending",
            createdAt: T(2),
            expiresAt: T(600),
          },
        ],
      }),
    );
    expect(items.map((i) => i.kind)).toEqual(["email", "bot"]);
    expect((items[1] as { after: { kind: string }[] }).after.map((s) => s.kind)).toEqual(["text", "approval"]);
    expect(lastUserMessage(items)).toBeNull();
    expect(answersEmail(items)).toBe(true);
    expect(firstNewIndex(items, Date.parse(T(0)))).toBe(0);
  });

  it("keeps the reply of the chat below its question when an email comes in between", () => {
    const items = buildThread(
      input({
        messages: [
          msg("u1", "user", "Question", "r1", 1),
          mail("e1", null, 2),
          msg("a1", "assistant", "Answer", "r1", 3),
        ],
        turns: [turn("r1", "done", 1)],
      }),
    );
    expect(items.map((i) => i.kind)).toEqual(["user", "bot", "email"]);
  });

  it("keeps a late answer and an answered Approval below the card", () => {
    const items = buildThread(
      input({
        messages: [
          mail("e1", "r1", 1),
          msg("a1", "assistant", "I ask you.", "r1", 2),
          msg("u1", "user", "Question", "r2", 3),
          msg("a2", "assistant", "Answer", "r2", 4),
          msg("a3", "assistant", "Sent.", "r3", 5),
        ],
        turns: [
          turn("r1", "done", 1, { origin: "email" }),
          turn("r2", "done", 3),
          turn("r3", "done", 5, { origin: "email", parentRunId: "r1" }),
        ],
      }),
    );
    expect(items.map((i) => i.kind)).toEqual(["email", "bot", "user", "bot"]);
    expect(items[1]).toMatchObject({ runIds: ["r1", "r3"], after: [{ message: { text: "Sent." } }] });
    expect(lastUserMessage(items)?.id).toBe("u1");
  });

  it("shows the saved text when the email comes from another version", () => {
    const items = buildThread(input({ messages: [mail("e1", null, 1, { sender: "new shape" })] }));
    expect(items).toMatchObject([{ kind: "user", text: expect.stringContaining("Email from pa@example.com") }]);
  });
});

describe("Reactions", () => {
  const up = [{ author: "user" as const, emoji: "👍" }];
  const reactOf = (items: ReturnType<typeof buildThread>) =>
    items.flatMap((i): unknown[][] =>
      i.kind === "bot"
        ? [...i.before, ...i.after].map((s) => (s.kind === "text" ? [s.message.text, s.react] : [s.kind]))
        : i.kind === "user"
          ? [[i.text, i.reactions]]
          : [],
    );
  const parts = (...content: string[]) => content.map((c) => ({ type: "text", content: c }));

  it("puts them on the last bubble of a message", () => {
    const tool = { type: "tool-call", id: "c1", name: "x", arguments: "{}", state: "complete" };
    const reply = msg("a1", "assistant", "", "r1", 2, { reactions: up });
    reply.parts = [...parts("Checking"), tool, ...parts("Done")] as never;
    const items = buildThread(
      input({ messages: [msg("u1", "user", "hi", "r1", 1, { reactions: up }), reply], turns: [turn("r1", "done", 1)] }),
    );
    expect(reactOf(items)).toEqual([
      ["hi", up],
      ["Checking", undefined],
      ["Done", { messageId: "a1", reactions: up }],
    ]);
  });

  it("follows a reply that streams, and uses only the saved list after it", () => {
    const user = msg("u1", "user", "hi", "r1", 1);
    const overlay = ["One", "Two"].map((text, i) => ({
      id: `m${i}`,
      role: "assistant" as const,
      runId: "r1",
      parts: parts(text),
    }));
    // `u1`: the message of the User in the same run has its own reaction.
    const liveReactions = { m0: up, u1: [{ author: "user" as const, emoji: "👀" }] };
    const streaming = buildThread(
      input({ messages: [user], turns: [turn("r1", "working", 1)], overlay, liveReactions }),
    );
    expect(reactOf(streaming).slice(1)).toEqual([
      ["One", undefined],
      ["Two", { messageId: "m0", reactions: up }],
    ]);
    const saved = msg("m0", "assistant", "One", "r1", 2);
    const after = buildThread(input({ messages: [user, saved], turns: [turn("r1", "done", 1)], liveReactions }));
    expect(reactOf(after)[1]).toEqual(["One", { messageId: "m0", reactions: undefined }]);
  });

  it("shows no Bot item for a reply that is only a reaction", () => {
    const user = msg("u1", "user", "Thanks", "r1", 1);
    const overlay = [{ id: "m1", role: "assistant" as const, runId: "r1", parts: parts("🎉") }];
    const working = buildThread(input({ messages: [user], turns: [turn("r1", "working", 1)], overlay }));
    expect(reactOf(working)).toEqual([["Thanks", undefined]]);
    const reactions = [{ author: "bot" as const, emoji: "🎉" }];
    const done = buildThread(input({ messages: [{ ...user, reactions }], turns: [turn("r1", "done", 1)] }));
    expect(done.map((i) => i.kind)).toEqual(["user"]);
  });

  it("never shows the emoji as a bubble, while the saved reaction still loads", () => {
    const user = msg("u1", "user", "Thanks", "r1", 1);
    const reacted = { ...user, reactions: [{ author: "bot" as const, emoji: "🎉" }] };
    const overlay = [{ id: "m1", role: "assistant" as const, runId: "r1", parts: parts("🎉") }];
    const working = turn("r1", "working", 1);
    const done = turn("r1", "done", 1);
    // The overlay stays after the Turn, and the reads of Turns and messages can end in each order.
    const steps = [
      { messages: [user], turns: [working] },
      { messages: [user], turns: [done] },
      { messages: [reacted], turns: [working] },
      { messages: [reacted], turns: [done] },
    ].map((step) => buildThread(input({ ...step, overlay })));
    for (const items of steps) expect(reactOf(items)).toHaveLength(1);
    expect(steps[1]!.map((i) => i.kind)).toEqual(["user"]);
    expect(reactOf(steps[3]!)).toEqual([["Thanks", reacted.reactions]]);
  });
});

describe("the order while the list of messages loads (#246)", () => {
  const reply = (runId: string, content: string) => ({
    id: `a_${runId}`,
    role: "assistant" as const,
    runId,
    parts: [{ type: "text" as const, content }],
  });
  const sent = (runId: string, text: string, s: number) => ({ runId, text, createdAt: Date.parse(T(s)) });
  const order = (over: Partial<ThreadInput>) =>
    buildThread(input(over)).map((i) =>
      i.kind === "user"
        ? i.text
        : i.kind === "bot"
          ? [...i.before, ...i.after].map((s) => (s.kind === "text" ? s.message.text : s.kind)).join()
          : "",
    );
  const old = [msg("u0", "user", "Before", "r0", 1), msg("a_r0", "assistant", "Old reply", "r0", 2)];
  const r0 = turn("r0", "done", 1);

  it("a reply that streams is below its User message, which the list does not have yet", () => {
    const over = { messages: old, overlay: [reply("r1", "New reply")], pending: [sent("r1", "Question", 9)] };
    const expected = ["Before", "Old reply", "Question", "New reply"];
    for (const status of ["working", "done"] as const)
      expect(order({ ...over, turns: [r0, turn("r1", status, 9)] })).toEqual(expected);
    // The status of the Turn can come later than the reply.
    expect(order({ ...over, turns: [r0] })).toEqual(expected);
  });

  it("the reply after an Approval is below the User message too", () => {
    const turns = [r0, turn("r1", "done", 9), turn("r2", "working", 10, { parentRunId: "r1" })];
    const over = { messages: old, turns, pending: [sent("r1", "Question", 9)] };
    expect(order({ ...over, overlay: [reply("r2", "Sent")] })).toEqual(["Before", "Old reply", "Question", "Sent"]);
    expect(order({ ...over, overlay: [] })).toEqual(["Before", "Old reply", "Question", ""]);
  });

  it("the answer to a steer message is below it, from the same Turn and from the next one", () => {
    const messages = [msg("u1", "user", "Question", "r1", 1), msg("a1", "assistant", "First part", "r1", 2)];
    const over = { messages, pending: [sent("r2", "And this", 9)] };
    const same = { turns: [turn("r1", "working", 1)], overlay: [reply("r1", "Answer")] };
    const next = {
      turns: [turn("r1", "done", 1), turn("r3", "working", 10, { parentRunId: "r1" })],
      overlay: [reply("r3", "Answer")],
    };
    const readIds = new Set([userMessageId("r2")]);
    for (const run of [same, next])
      expect(order({ ...over, ...run, readIds }).filter(Boolean)).toEqual([
        "Question",
        "First part",
        "And this",
        "Answer",
      ]);
    // The Bot did not read it yet.
    expect(order({ ...over, ...same })).toEqual(["Question", "First part,Answer", "And this"]);
  });

  it("a newer message that waits stays below the reply to the older one", () => {
    const pending = [sent("r1", "Question", 9), sent("r2", "And this", 10)];
    const over = { messages: old, turns: [r0, turn("r1", "working", 9)], overlay: [reply("r1", "New reply")] };
    expect(order({ ...over, pending })).toEqual(["Before", "Old reply", "Question", "New reply", "And this"]);
  });
});

it("groups the parts of one call and keeps the old Live Call message readable", () => {
  const call = { id: crypto.randomUUID(), seconds: 7, lost: false, count: 2 };
  const messages = [
    msg("old", "user", "Live Call\n\nYou: Old", null, 0),
    ...["You: First", "Chief: Last"].map((line, i) =>
      msg("c" + i, "user", "", null, i + 1, { parts: [{ type: "text", content: "Live Call\n\n" + line, call }] }),
    ),
  ];
  const items = buildThread(input({ messages }));
  expect(items).toMatchObject([
    { text: "Live Call\n\nYou: Old" },
    { text: "Live Call\n\nYou: First\n\nChief: Last", call },
  ]);
  expect(lastUserMessage(items)).toBeNull();
});
