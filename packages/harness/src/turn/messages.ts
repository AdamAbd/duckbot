import type { ChatMessage, MessagePart } from "@duckbot/domain";
import { EventType, type ModelMessage, type StreamChunk } from "@tanstack/ai";
import { quotedTexts } from "./quotes";
import { reactionNote } from "./reactions";

export type HistoryMessage = Pick<ChatMessage, "role" | "parts" | "reactions"> & {
  /** Persisted message ID (for stable compaction cuts). */
  id?: string;
  /** Persisted sequence number in the thread. */
  seq?: number;
  /** Omit tool calls and tool results from the Model request (for example a finished Heartbeat). */
  omitTools?: boolean;
};

/** Persisted identity of the message that produced a `ModelMessage`. */
export interface MessageOrigin {
  id?: string;
  seq?: number;
}
type ToolCallPart = Extract<MessagePart, { type: "tool-call" }>;
type ToolResultPart = Extract<MessagePart, { type: "tool-result" }>;

/**
 * Convert persisted messages to Model messages. Assistant parts split into OpenAI-shaped turns:
 * an assistant message with `toolCalls`, then one `tool` message per result. A tool call with no
 * result anywhere is dropped (the Model API rejects it), except the calls in `pendingToolCallIds`:
 * those are the calls an Approval continuation resumes.
 *
 * A result can be in a later message, after other messages, when the User answered an Approval
 * late. The Model API wants each result directly after its call, so it moves there.
 *
 * A reaction of the User becomes one line of data beside its message. The line comes before a User
 * message, because the last User message must stay the newest one. A Quote also becomes one line before its
 * message. A reaction of the Bot was its answer.
 *
 * `model` is the Model that reads the history. Only this Model gets back the thought signatures that it made.
 */
export function toModelMessages(
  history: ReadonlyArray<HistoryMessage>,
  options: {
    pendingToolCallIds?: ReadonlySet<string>;
    model?: string;
    /** Parallel array filled with the persisted origin (`id`, `seq`) of each emitted `ModelMessage`. */
    origins?: Array<MessageOrigin | null>;
  } = {},
): ModelMessage[] {
  const resolved = new Map<string, ToolResultPart>();
  for (const m of history) {
    if (m.omitTools) continue;
    for (const p of m.parts) if (p.type === "tool-result") resolved.set(p.toolCallId, p);
  }
  const moved = new Set<string>();
  const emittedCalls = new Set<string>();
  const keep = (id: string) => resolved.has(id) || options.pendingToolCallIds?.has(id) === true;

  const out: ModelMessage[] = [];
  const push = (msg: ModelMessage, source: HistoryMessage) => {
    if (options.origins) {
      options.origins.push(
        source.id !== undefined || source.seq !== undefined
          ? {
              ...(source.id !== undefined ? { id: source.id } : {}),
              ...(source.seq !== undefined ? { seq: source.seq } : {}),
            }
          : null,
      );
    }
    out.push(msg);
  };
  for (const m of history) {
    if (m.role === "system") continue;
    const byUser = m.reactions?.find((r) => r.author === "user");
    if (m.role === "user") {
      const texts = quotedTexts(m.parts);
      const text = texts.length > 0;
      if (text && byUser) push({ role: "user", content: reactionNote(byUser, "the message below") }, m);
      for (const content of texts) push({ role: "user", content }, m);
      const byBot = m.reactions?.find((r) => r.author === "bot");
      if (text && byBot) push({ role: "assistant", content: byBot.emoji }, m);
      continue;
    }
    let text = "";
    let calls: ToolCallPart[] = [];
    let open = false;
    let emitted = false;
    const own = new Set(m.omitTools ? [] : m.parts.flatMap((p) => (p.type === "tool-result" ? [p.toolCallId] : [])));
    const flush = () => {
      if (!open) return;
      const hasText = text.trim().length > 0;
      if (hasText || calls.length > 0) {
        push(
          {
            role: "assistant",
            content: hasText ? text : null,
            ...(calls.length > 0
              ? {
                  toolCalls: calls.map((c) => ({
                    id: c.id,
                    type: "function" as const,
                    function: { name: c.name, arguments: c.arguments || "{}" },
                    ...(c.signature && c.signature.model === options.model
                      ? { metadata: { thoughtSignature: c.signature.value } }
                      : {}),
                  })),
                }
              : {}),
          },
          m,
        );
        emitted = true;
        for (const c of calls) {
          emittedCalls.add(c.id);
          const result = own.has(c.id) ? undefined : resolved.get(c.id);
          if (!result || moved.has(c.id)) continue;
          moved.add(c.id);
          push({ role: "tool", content: result.content, toolCallId: c.id }, m);
        }
      }
      text = "";
      calls = [];
      open = false;
    };
    for (const p of m.parts) {
      if (p.type === "text") {
        if (calls.length > 0) flush();
        open = true;
        text += p.content;
      } else if (p.type === "tool-call") {
        if (m.omitTools || !keep(p.id)) continue;
        open = true;
        calls.push(p);
      } else if (p.type === "tool-result") {
        if (m.omitTools) continue;
        flush();
        if (!moved.has(p.toolCallId) && emittedCalls.has(p.toolCallId)) {
          moved.add(p.toolCallId);
          push({ role: "tool", content: p.content, toolCallId: p.toolCallId }, m);
        }
      }
    }
    flush();
    // A call that waits for its result must stay the last message.
    const waits = !m.omitTools && m.parts.some((p) => p.type === "tool-call" && !resolved.has(p.id) && keep(p.id));
    if (emitted && byUser && !waits) push({ role: "user", content: reactionNote(byUser, "your message above") }, m);
  }
  return out;
}

/** True while a `request_secret` card in this message still waits for an answer. */
export function hasPendingSecretRequest(parts: ReadonlyArray<MessagePart>): boolean {
  const ids = parts
    .filter((p): p is Extract<MessagePart, { type: "secret-request" }> => p.type === "secret-request")
    .map((p) => p.requestId);
  if (ids.length === 0) return false;
  return parts.some(
    (p) =>
      p.type === "tool-result" &&
      p.content.includes('"status":"requested"') &&
      ids.some((id) => p.content.includes(`"requestId":"${id}"`)),
  );
}

/** The id of the card in the result of `request_secret`. */
export function secretRequestIdOf(result: string): string | undefined {
  return /"requestId":"(sreq_[A-Za-z0-9-]+)"/.exec(result)?.[1];
}

/** How the User answered a `request_secret` card. The name only: a Secret value never comes here (ADR 0008). */
export interface SecretAnswer {
  requestId: string;
  name: string;
  status: "saved" | "cancelled";
}

/**
 * The User answered a `request_secret` card: its stored tool result says so, and each later turn
 * reads it. Returns the same array when nothing changes.
 */
export function answerSecretRequest(parts: MessagePart[], { requestId, name, status }: SecretAnswer): MessagePart[] {
  const content = JSON.stringify(
    status === "saved"
      ? {
          status: "saved",
          requestId,
          name,
          note: "The Secret is in Vault. Use it by its name. You never see the value.",
        }
      : {
          status: "not_added",
          requestId,
          note: "The User selected Not now. Do not wait for this Secret, and do not ask again unless the User wants it.",
        },
  );
  // After an Approval, the call is in an earlier message: read only the result.
  const asked = (p: MessagePart): p is ToolResultPart =>
    p.type === "tool-result" &&
    p.content.includes('"status":"requested"') &&
    p.content.includes(`"requestId":"${requestId}"`);
  return parts.some(asked) ? parts.map((p) => (asked(p) ? { ...p, content } : p)) : parts;
}

/** Fixed sentence for the turn that continues after `Not now`. Secret names only. */
export function notAddedNote(names: ReadonlyArray<string>): string {
  return `Duck Bot: the User selected Not now for ${names.join(", ")}. It is not in Vault. Continue without it, or say in one sentence what you cannot do. Do not ask for it again unless the User wants it.`;
}

/** Fixed sentences for the turn that continues after the User answered. The last answer for a name counts. */
export function secretAnswersNote(answers: ReadonlyArray<Pick<SecretAnswer, "name" | "status">>): string {
  const last = new Map(answers.map((a) => [a.name, a.status]));
  const names = (status: SecretAnswer["status"]) => [...last].filter(([, s]) => s === status).map(([name]) => name);
  const saved = names("saved");
  const declined = names("cancelled");
  return [
    saved.length > 0
      ? `Duck Bot: the User saved ${saved.join(", ")} in Vault. Continue the work that needed it. Do not repeat completed actions.`
      : "",
    declined.length > 0 ? notAddedNote(declined) : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Builds the ordered parts of one assistant message from the AG-UI stream. */
export class PartsBuilder {
  readonly parts: MessagePart[] = [];

  private last(): MessagePart | undefined {
    return this.parts[this.parts.length - 1];
  }

  private call(id: string): ToolCallPart | undefined {
    return this.parts.find((p): p is ToolCallPart => p.type === "tool-call" && p.id === id);
  }

  get text(): string {
    return this.parts
      .filter((p) => p.type === "text")
      .map((p) => (p as { content: string }).content)
      .join("");
  }

  get hasContent(): boolean {
    return this.parts.some((p) => p.type === "text" || p.type === "tool-call" || p.type === "thinking");
  }

  /** `model` is the Model that made the chunk. */
  add(chunk: StreamChunk, model?: string): void {
    switch (chunk.type) {
      case EventType.TEXT_MESSAGE_CONTENT: {
        const last = this.last();
        if (last?.type === "text") last.content += chunk.delta;
        else this.parts.push({ type: "text", content: chunk.delta });
        break;
      }
      case EventType.REASONING_MESSAGE_CONTENT: {
        const last = this.last();
        if (last?.type === "thinking") last.content += chunk.delta;
        else this.parts.push({ type: "thinking", content: chunk.delta });
        break;
      }
      case EventType.TOOL_CALL_START:
        if (!this.call(chunk.toolCallId)) {
          const { thoughtSignature: value } = (chunk.metadata ?? {}) as { thoughtSignature?: unknown };
          this.parts.push({
            type: "tool-call",
            id: chunk.toolCallId,
            name: chunk.toolCallName,
            arguments: "",
            state: "input-streaming",
            ...(model && typeof value === "string" && value ? { signature: { model, value } } : {}),
          });
        }
        break;
      case EventType.TOOL_CALL_ARGS: {
        const c = this.call(chunk.toolCallId);
        if (c) c.arguments += chunk.delta;
        break;
      }
      case EventType.TOOL_CALL_END: {
        const c = this.call(chunk.toolCallId);
        if (c) {
          const input = (chunk as { input?: unknown }).input;
          if (input !== undefined) c.arguments = JSON.stringify(input);
          c.state = "input-complete";
        }
        break;
      }
      case EventType.TOOL_CALL_RESULT: {
        const result = toolResultPart(chunk);
        const c = this.call(result.toolCallId);
        if (c) c.state = result.state === "error" ? "error" : "complete";
        this.parts.push(result);
        break;
      }
      default:
        break;
    }
  }

  markApprovalRequested(toolCallId: string, approvalId: string): void {
    const c = this.call(toolCallId);
    if (c) c.state = "approval-requested";
    this.parts.push({ type: "approval", approvalId });
  }

  addSecretRequest(requestId: string): void {
    if (!this.parts.some((p) => p.type === "secret-request" && p.requestId === requestId)) {
      this.parts.push({ type: "secret-request", requestId });
    }
  }
}

/** Read a `TOOL_CALL_RESULT` chunk into a part (state and outcome from TanStack metadata). */
export function toolResultPart(chunk: StreamChunk): ToolResultPart {
  const c = chunk as {
    toolCallId: string;
    content?: unknown;
    metadata?: { tanstack?: { state?: string; toolResultOutcome?: string }; toolResultOutcome?: string };
  };
  const content = typeof c.content === "string" ? c.content : JSON.stringify(c.content ?? null);
  const meta = c.metadata?.tanstack;
  const outcomeRaw = meta?.toolResultOutcome ?? c.metadata?.toolResultOutcome;
  const outcome: ToolResultPart["outcome"] =
    outcomeRaw === "denied" ? "denied" : outcomeRaw === "cancelled" ? "cancelled" : "ok";
  const isError = meta?.state === "output-error" || content.startsWith('{"error":');
  return { type: "tool-result", toolCallId: c.toolCallId, content, state: isError ? "error" : "complete", outcome };
}
