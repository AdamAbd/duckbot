/**
 * Mapping layer: TanStack AI `UIMessage` (from `useChat`) → chat view models.
 *
 * The input types below are structural copies of the `@tanstack/ai` 1.12 part shapes, so this
 * package needs no SDK dependency at runtime. `mapping.test.ts` checks that real `UIMessage`
 * values fit them. Rules come from docs/architecture/chat.md ("Tool State to Trace Status").
 *
 * Approvals are NOT mapped here: an Approval card renders only from server `ApprovalStore`
 * data and `useChat` interrupts (ADR 0011). A tool part never makes anything "approved".
 */
import type {
  BotTurnData,
  ChatMessageData,
  WorkStep,
  WorkStepStatus,
  WorkedTraceData,
  WorkedTraceState,
} from "./model";

export type SourceToolCallState =
  | "awaiting-input"
  | "input-streaming"
  | "input-complete"
  | "approval-requested"
  | "approval-responded"
  | "complete"
  | "error";

export type SourcePart =
  | { type: "text"; content: string }
  | { type: "thinking"; content: string }
  | { type: "tool-call"; id: string; name: string; arguments: string; state: SourceToolCallState; output?: unknown }
  | {
      type: "tool-result";
      toolCallId: string;
      content: unknown;
      state: "streaming" | "complete" | "error";
      outcome?: string;
      error?: string;
    }
  | { type: string };

export interface SourceMessage {
  id: string;
  role: "system" | "user" | "assistant" | "activity";
  parts: readonly SourcePart[];
  createdAt?: Date;
}

type ToolCall = Extract<SourcePart, { type: "tool-call" }>;
type ToolResult = Extract<SourcePart, { type: "tool-result" }>;

/** chat.md table: TanStack tool state (+ joined result) → Trace status. */
export function toolStateToStepStatus(state: SourceToolCallState, result?: ToolResult): WorkStepStatus {
  if (result?.outcome === "denied") return "denied";
  if (result?.outcome === "cancelled") return "stopped";
  if (state === "error" || result?.state === "error") return "error";
  switch (state) {
    case "awaiting-input":
    case "input-streaming":
    case "input-complete":
    case "approval-responded":
      return result?.state === "complete" ? "done" : "running";
    case "approval-requested":
      return "pending";
    case "complete":
      return "done";
  }
}

/** `1m 12s`, `40s`, `2h 5m`. */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  if (m > 0) return s > 0 ? `${m}m ${s}s` : `${m}m`;
  return `${s}s`;
}

/** Default step sentence when the screen gives no label: `search_gmail` → `Search gmail`. */
export function humanizeToolName(name: string): string {
  const words = name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_\-.]+/g, " ")
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function stringify(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return undefined;
  }
}

export interface MapOptions {
  /**
   * Plain-sentence label for a step. Unknown tools (MCP, Composio) must still get a line,
   * so the default falls back to `humanizeToolName`.
   */
  stepLabel?: (tool: { name: string; status: WorkStepStatus; input?: string }) => string;
  /** The turn is still running (useChat `isLoading` for the last assistant message). */
  running?: boolean;
  /** The User pressed Stop. */
  stopped?: boolean;
  elapsedMs?: number;
}

/** Map one assistant `UIMessage` to a Bot turn: Worked Trace + reply text. */
export function mapAssistantMessage(message: SourceMessage, options: MapOptions = {}): BotTurnData {
  const label = options.stepLabel ?? ((tool) => humanizeToolName(tool.name));
  const results = new Map<string, ToolResult>();
  for (const part of message.parts) {
    if (part.type === "tool-result") {
      const result = part as ToolResult;
      results.set(result.toolCallId, result);
    }
  }

  const steps: WorkStep[] = [];
  const messages: ChatMessageData[] = [];
  let text = "";
  const flush = (streaming = false) => {
    if (text.trim())
      messages.push({
        id: messages.length ? `${message.id}:text:${messages.length}` : `${message.id}:text`,
        sender: "bot",
        text,
        streaming,
      });
    text = "";
  };
  let pendingThinking: string[] = [];
  let thinkingAfter: string | undefined;

  for (const part of message.parts) {
    // A tool separates the progress update from the answer. Token chunks stay together.
    if (part.type === "tool-call" || part.type === "tool-result") flush();
    if (part.type === "thinking") {
      pendingThinking.push((part as { content: string }).content);
    } else if (part.type === "tool-call") {
      const call = part as ToolCall;
      const result = results.get(call.id);
      const status = toolStateToStepStatus(call.state, result);
      const input = call.arguments || undefined;
      steps.push({
        id: call.id,
        label: label({ name: call.name, status, input }),
        status,
        input,
        output: result ? stringify(result.error ?? result.content) : stringify(call.output),
        thinkingBefore: pendingThinking.length > 0 ? pendingThinking.join("\n\n") : undefined,
      });
      pendingThinking = [];
    } else if (part.type === "text") {
      text += (part as { content: string }).content;
    }
  }
  if (pendingThinking.length > 0) thinkingAfter = pendingThinking.join("\n\n");

  const running = options.running ?? steps.some((s) => s.status === "running");
  const failed = steps.some((s) => s.status === "error");
  const state: WorkedTraceState = options.stopped ? "stopped" : running ? "working" : failed ? "failed" : "done";

  flush(running && !options.stopped);

  const hasWork = steps.length > 0 || Boolean(thinkingAfter);
  const trace: WorkedTraceData | undefined =
    hasWork || state === "working" ? { state, steps, elapsedMs: options.elapsedMs ?? 0, thinkingAfter } : undefined;

  return { id: message.id, trace, messages };
}

/** Map a User `UIMessage` to a User message (text parts joined). */
export function mapUserMessage(message: SourceMessage): ChatMessageData {
  const text = message.parts
    .filter((p): p is { type: "text"; content: string } => p.type === "text")
    .map((p) => p.content)
    .join("");
  return { id: message.id, sender: "user", text };
}

/** Folded-row label for a Worked Trace (copy from Figma). */
export function workedTraceLabel(trace: Pick<WorkedTraceData, "state" | "steps" | "elapsedMs">): string {
  const time = formatDuration(trace.elapsedMs);
  switch (trace.state) {
    case "working": {
      const current = [...trace.steps].reverse().find((s) => s.status === "running" || s.status === "pending");
      return current ? `${current.label} · ${time}` : `Working · ${time}`;
    }
    case "done":
      return `Worked for ${time}`;
    case "stopped":
      return `You stopped after ${time}`;
    case "failed": {
      const n = trace.steps.filter((s) => s.status === "error").length;
      return `Couldn't finish · ${n} ${n === 1 ? "step" : "steps"} failed`;
    }
  }
}
