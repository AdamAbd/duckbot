import { BaseTextAdapter } from "@tanstack/ai/adapters";
import { EventType, type AdapterYieldChunk, type TextOptions } from "@tanstack/ai";
import { codingTaskFits, type CodingAgent, type CodingExecutor, type DesktopView } from "@duckbot/domain";
import type { SecretLedger } from "../permissions/redaction";
import { COPY_RULE, copyContext, QUOTE_START } from "./quotes";

export function canChatOnDesktop(
  desktop: DesktopView | null,
  agent: CodingAgent,
  folder: string | null,
  localLogin = agent !== "claude-code" && agent !== "opencode",
) {
  return (
    desktop?.presence === "online" &&
    (!folder || desktop.folders.some((f) => f.path === folder)) &&
    desktop.agents.some(
      (a) =>
        a.agent === agent &&
        a.installed &&
        (agent !== "opencode" || (a.version === "2.7.0" && !localLogin)) &&
        (!localLogin
          ? a.authMethods.includes("api_key")
          : a.login === "signed_in" && a.authMethods.includes("local_login")),
    )
  );
}

function answer(content: unknown) {
  try {
    const result = typeof content === "string" ? JSON.parse(content) : content;
    if (
      /401 unauthorized|missing bearer|not signed in|sign in with codex/i.test(String(result?.error ?? result?.summary))
    )
      return "Check the agent sign-in or API key on the selected Computer, then try again.";
    if (typeof result?.error === "string") return result.error;
    if (result?.status === "succeeded")
      return result.output || result.summary || "The Coding Agent finished. See the Run for details.";
    if (result?.status === "cancelled") return "The Coding Agent stopped.";
    if (result?.status === "failed" || result?.status === "timed_out")
      return result.summary || "The Coding Agent could not finish. Check the Run for details.";
  } catch {
    /* A denied Approval can return plain text. */
  }
  return "The Coding Agent did not run. Check the Approval and Computer settings.";
}

/** Use the normal execute gate and Approval continuation for the selected CLI. Never parse its reply as a tool call. */
export class AgentChat extends BaseTextAdapter<
  CodingAgent,
  Record<string, unknown>,
  readonly ["text"],
  Record<"text" | "image" | "audio" | "video" | "document", unknown>
> {
  readonly name = "duckbot-agent";
  private dispatched = false;
  /** The message is too long, so the Coding Agent gets nothing of it. */
  onTooLong?: () => void;
  constructor(
    agent: CodingAgent,
    private readonly where: CodingExecutor,
    private readonly instructions: string | { copied: string },
    private readonly ledger: SecretLedger,
    private readonly project?:
      | { desktopId: string; folder?: string; readOnly: boolean; projectTask?: string }
      | { computerId: string },
  ) {
    super({}, agent);
  }
  async structuredOutput(): Promise<never> {
    throw new Error("Coding Agents only support interactive text.");
  }
  async *chatStream(options: TextOptions): AsyncIterable<AdapterYieldChunk> {
    const model = this.model;
    const runId = options.runId ?? crypto.randomUUID();
    const threadId = options.threadId;
    const messages = options.messages;
    const last = messages.at(-1);
    yield { type: EventType.RUN_STARTED, model, runId, threadId, timestamp: Date.now() };
    if (last?.role === "tool" || this.dispatched || options.parentRunId) {
      const messageId = crypto.randomUUID();
      const delta = answer(last?.role === "tool" ? last.content : null);
      yield { type: EventType.TEXT_MESSAGE_START, model, messageId, role: "assistant", timestamp: Date.now() };
      yield { type: EventType.TEXT_MESSAGE_CONTENT, model, messageId, delta, timestamp: Date.now() };
      yield { type: EventType.TEXT_MESSAGE_END, model, messageId, timestamp: Date.now() };
      yield { type: EventType.RUN_FINISHED, model, runId, threadId, finishReason: "stop", timestamp: Date.now() };
      return;
    }
    // Only visible conversation text. Exclude tool results, hidden prompts, Memory and Vault data.
    const history = messages
      .filter((m) => m.role === "user" || m.role === "assistant")
      .slice(-10)
      .map((m) => {
        const text =
          typeof m.content === "string"
            ? m.content
            : m.content?.map((p) => (p.type === "text" ? p.content : "")).join("");
        return text ? m.role + ": " + text : "";
      })
      .filter(Boolean);
    let latest = history.pop() ?? "";
    // The Quote belongs to the newest message, not to the context, which can be cut.
    if (history.at(-1)?.startsWith(`user: ${QUOTE_START}`)) latest = `${history.pop()}\n${latest}`;
    const instructions = this.instructions;
    const guidance =
      typeof instructions === "string"
        ? instructions && "Bot instructions: " + instructions
        : instructions.copied.trim() && COPY_RULE + "\n" + copyContext(instructions.copied);
    const prompt = [latest, guidance].filter(Boolean).join("\n\n");
    // Earlier messages only fill a short task.
    const remaining = 20000 - prompt.length - 40;
    const context = remaining > 0 ? history.join("\n").slice(-remaining) : "";
    const task = this.ledger.redact(context ? prompt + "\n\nPrevious conversation for context:\n" + context : prompt);
    if (!task) {
      yield { type: EventType.RUN_ERROR, model, message: "Agent context unavailable", timestamp: Date.now() };
      return;
    }
    if (!codingTaskFits(task, this.where)) {
      this.onTooLong?.();
      const messageId = crypto.randomUUID();
      const delta = "This message is too long for a Coding Agent. Send less text or fewer files.";
      yield { type: EventType.TEXT_MESSAGE_START, model, messageId, role: "assistant", timestamp: Date.now() };
      yield { type: EventType.TEXT_MESSAGE_CONTENT, model, messageId, delta, timestamp: Date.now() };
      yield { type: EventType.TEXT_MESSAGE_END, model, messageId, timestamp: Date.now() };
      yield { type: EventType.RUN_FINISHED, model, runId, threadId, finishReason: "stop", timestamp: Date.now() };
      return;
    }
    this.dispatched = true;
    const toolCallId = "agent_" + crypto.randomUUID();
    yield {
      type: EventType.TOOL_CALL_START,
      model,
      toolCallId,
      toolCallName: "coding_agent",
      index: 0,
      timestamp: Date.now(),
    };
    yield {
      type: EventType.TOOL_CALL_ARGS,
      model,
      toolCallId,
      delta: JSON.stringify({ agent: model, where: this.where, task, ...this.project }),
      timestamp: Date.now(),
    };
    yield { type: EventType.TOOL_CALL_END, model, toolCallId, timestamp: Date.now() };
    yield { type: EventType.RUN_FINISHED, model, runId, threadId, finishReason: "tool_calls", timestamp: Date.now() };
  }
}
