import { describe, expect, it } from "vite-plus/test";
import { formatDuration, mapAssistantMessage, toolStateToStepStatus, workedTraceLabel } from "./mapping";

describe("toolStateToStepStatus (chat.md state table)", () => {
  it("maps running, pending, done and error states", () => {
    expect(toolStateToStepStatus("input-streaming")).toBe("running");
    expect(toolStateToStepStatus("input-complete")).toBe("running");
    expect(toolStateToStepStatus("approval-requested")).toBe("pending");
    expect(toolStateToStepStatus("complete")).toBe("done");
    expect(toolStateToStepStatus("error")).toBe("error");
  });

  it("never treats a denied or cancelled tool as done", () => {
    const denied = toolStateToStepStatus("complete", {
      type: "tool-result",
      toolCallId: "a",
      content: "",
      state: "complete",
      outcome: "denied",
    } as never);
    expect(denied).not.toBe("done");
  });
});

describe("formatDuration", () => {
  it("uses short units", () => {
    expect(formatDuration(40_000)).toBe("40s");
    expect(formatDuration(72_000)).toBe("1m 12s");
  });
});

describe("mapAssistantMessage", () => {
  const message = {
    id: "m1",
    role: "assistant" as const,
    parts: [
      { type: "thinking" as const, content: "Look at the inbox first." },
      {
        type: "tool-call" as const,
        id: "t1",
        name: "gmail_search",
        arguments: '{"q":"is:unread"}',
        state: "input-complete" as const,
      },
      { type: "tool-result" as const, toolCallId: "t1", content: "3 threads", state: "complete" as const },
      { type: "text" as const, content: "You have 3 unread threads." },
    ],
  };

  it("joins tool calls and results into steps and keeps text as a Bot message", () => {
    const turn = mapAssistantMessage(message, { elapsedMs: 12_000, running: false });
    expect(turn.trace?.steps).toHaveLength(1);
    expect(turn.trace?.steps[0]?.thinkingBefore).toBe("Look at the inbox first.");
    expect(turn.trace?.steps[0]?.output).toBe("3 threads");
    expect(turn.messages[0]?.text).toBe("You have 3 unread threads.");
  });

  it("splits progress from the result without splitting streamed tokens or adding empty bubbles", () => {
    const parts = [
      { type: "text", content: "Gue cek " },
      { type: "text", content: "dulu." },
      ...message.parts.slice(0, 3),
      { type: "text", content: "  " },
      ...message.parts.slice(1, 3),
      { type: "text", content: "Beres. " },
      { type: "text", content: "Semua lulus." },
    ];
    for (const running of [true, false]) {
      const turn = mapAssistantMessage({ ...message, parts }, { running });
      expect(turn.messages).toEqual([
        { id: "m1:text", sender: "bot", text: "Gue cek dulu.", streaming: false },
        { id: "m1:text:1", sender: "bot", text: "Beres. Semua lulus.", streaming: running },
      ]);
    }
    expect(
      mapAssistantMessage({ ...message, parts: parts.slice(0, 5) }, { running: true }).messages[0]?.streaming,
    ).toBe(false);
  });
  it("marks a stopped turn as stopped", () => {
    expect(mapAssistantMessage(message, { stopped: true }).trace?.state).toBe("stopped");
  });

  it("does not create approvals: approval state is only `pending` on the step", () => {
    const turn = mapAssistantMessage({
      id: "m2",
      role: "assistant",
      parts: [{ type: "tool-call", id: "t2", name: "send_email", arguments: "{}", state: "approval-requested" }],
    });
    expect(turn.trace?.steps[0]?.status).toBe("pending");
    expect(JSON.stringify(turn)).not.toContain("approved");
  });
});

describe("workedTraceLabel", () => {
  it("uses the Figma copy", () => {
    expect(workedTraceLabel({ state: "done", steps: [], elapsedMs: 72_000 })).toBe("Worked for 1m 12s");
    expect(workedTraceLabel({ state: "stopped", steps: [], elapsedMs: 40_000 })).toBe("You stopped after 40s");
    expect(
      workedTraceLabel({
        state: "failed",
        steps: [{ id: "a", label: "Checking Gmail", status: "error" }],
        elapsedMs: 1,
      }),
    ).toBe("Couldn't finish · 1 step failed");
    expect(
      workedTraceLabel({
        state: "working",
        steps: [{ id: "a", label: "Checking Gmail", status: "running" }],
        elapsedMs: 12_000,
      }),
    ).toBe("Checking Gmail · 12s");
  });
});
