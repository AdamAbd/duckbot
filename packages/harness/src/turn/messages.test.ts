import type { MessagePart } from "@duckbot/domain";
import { describe, expect, it } from "vite-plus/test";
import { toModelMessages } from "./messages";

const text = (content: string): MessagePart => ({ type: "text", content });
const call = (id: string) =>
  ({ type: "tool-call", id, name: "echo_send", arguments: "{}", state: "approval-responded" }) as MessagePart;
const result = (toolCallId: string, content: string) =>
  ({ type: "tool-result", toolCallId, content, state: "complete" }) as MessagePart;

describe("toModelMessages with a late Approval (EG-06)", () => {
  it("puts the late result directly after its call, and only there", () => {
    const messages = toModelMessages([
      { role: "user", parts: [text("Send it")] },
      { role: "assistant", parts: [call("c1")] },
      { role: "user", parts: [text("Something else")] },
      { role: "assistant", parts: [text("Sure")] },
      { role: "assistant", parts: [result("c1", "sent"), text("It is sent.")] },
    ]);
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "tool", "user", "assistant", "assistant"]);
    expect(messages[2]).toMatchObject({ role: "tool", toolCallId: "c1", content: "sent" });
  });

  it("keeps a result of the same message in its place", () => {
    const messages = toModelMessages([
      { role: "user", parts: [text("Send it")] },
      { role: "assistant", parts: [call("c1"), result("c1", "sent"), text("Done")] },
    ]);
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "tool", "assistant"]);
  });
});

describe("toModelMessages with omitTools (#501)", () => {
  it("omits tool calls and tool results while keeping report text", () => {
    const messages = toModelMessages([
      {
        role: "assistant",
        parts: [call("c1"), result("c1", "huge"), text("Short report")],
        omitTools: true,
      },
      { role: "user", parts: [text("Thanks")] },
    ]);
    expect(messages).toEqual([
      { role: "assistant", content: "Short report" },
      { role: "user", content: "Thanks" },
    ]);
  });

  it("omits an assistant message that has no non-whitespace text after removing tools", () => {
    const messages = toModelMessages([
      {
        role: "assistant",
        parts: [call("c1"), result("c1", "huge"), text("   \n ")],
        omitTools: true,
      },
      { role: "user", parts: [text("Hello")] },
    ]);
    expect(messages).toEqual([{ role: "user", content: "Hello" }]);
  });

  it("never emits an orphan tool result when its tool call was omitted", () => {
    const messages = toModelMessages([
      { role: "assistant", parts: [call("c1")], omitTools: true },
      { role: "assistant", parts: [result("c1", "sent"), text("Report")] },
    ]);
    expect(messages).toEqual([{ role: "assistant", content: "Report" }]);
  });
});
