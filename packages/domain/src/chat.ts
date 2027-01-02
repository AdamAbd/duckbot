import { z } from "zod";
import { ChatFileState } from "./chat-files";
import { IncomingEmail } from "./email";
import { Id, Timestamp } from "./ids";
import { Quote } from "./quote";
import { Reaction } from "./reaction";
import { MAX_USER_MESSAGE_CHARS, MessageDelivery } from "./work";

/** Allow a full call in one request so the server can remove Secrets before it splits the text. */
export const MAX_CALL_CHARS = 1_000_000;

/** Keep speaker lines together. Repeat the speaker name when one line spans messages. */
export function liveCallMessages(text: string): string[] {
  const header = "Live Call\n\n";
  const capacity = MAX_USER_MESSAGE_CHARS - header.length;
  const messages: string[] = [];
  let body = "";
  for (let line of text.split("\n\n")) {
    if (body && body.length + 2 + line.length > capacity) {
      messages.push(header + body);
      body = "";
    }
    const speaker = line.match(/^[^\n]{1,128}?: /)?.[0] ?? "";
    while (line.length > capacity) {
      const space = line.lastIndexOf(" ", capacity);
      let cut = space > capacity / 2 ? space : capacity;
      if (/[\uD800-\uDBFF]/.test(line.charAt(cut - 1))) cut--;
      messages.push(header + line.slice(0, cut));
      line = speaker + line.slice(cut).trimStart();
    }
    body = body ? body + "\n\n" + line : line;
  }
  if (body) messages.push(header + body);
  return messages;
}

/** Exact text for the Durable Object WebSocket auto-response. */
export const CHAT_PING = "duckbot.ping";
export const CHAT_PONG = "duckbot.pong";
export const CHAT_PING_MS = 30_000;

/**
 * Chat messages, shaped like TanStack AI `UIMessage` parts (chat.md "Rendering Parts"):
 * text parts use `content`, thinking parts use `type: "thinking"`, and each `tool-call` part
 * joins its `tool-result` part by `toolCallId`.
 *
 * Naming: `ChatThread` is the TanStack AI `threadId` container of a 1:1 chat with one Bot.
 * It is not the Glossary **Thread** (one discussion inside a Channel); see `ChannelThread`.
 */

export const CallEnd = z.strictObject({
  id: z.uuid(),
  seconds: z.number().int().min(0).max(31_536_000),
  lost: z.boolean(),
});
export type CallEnd = z.infer<typeof CallEnd>;
export const SavedCall = CallEnd.extend({ count: z.number().int().positive() });
export type SavedCall = z.infer<typeof SavedCall>;

export const TextPart = z.object({
  /** The words stay in content for earlier clients. */
  call: SavedCall.optional().catch(undefined),
  type: z.literal("text"),
  content: z.string(),
  /** File id → what the Bot could not read. Only the server sets it, when it reads the files. */
  fileStates: z.record(z.string(), ChatFileState).optional(),
  /**
   * What this User message replies to. `content` does not have it, so an older app shows the plain message. A
   * Quote from another version must not break the list of messages.
   */
  quote: Quote.optional().catch(undefined),
  /**
   * This User message is an incoming email. `content` is what the Bot reads, and it is what an older app
   * shows. A value from another version must not break the list of messages.
   */
  email: IncomingEmail.optional().catch(undefined),
});
export const ThinkingPart = z.object({ type: z.literal("thinking"), content: z.string() });

export const ToolCallState = z.enum([
  "awaiting-input",
  "input-streaming",
  "input-complete",
  "approval-requested",
  "approval-responded",
  "complete",
  "error",
]);
export type ToolCallState = z.infer<typeof ToolCallState>;

export const ToolCallPart = z.object({
  type: z.literal("tool-call"),
  id: z.string(),
  name: z.string(),
  arguments: z.string(),
  state: ToolCallState,
  /** The thought signature of a Gemini Model for this call. Only the same Model gets it back. */
  signature: z.object({ model: z.string(), value: z.string() }).optional(),
});

export const ToolResultPart = z.object({
  type: z.literal("tool-result"),
  toolCallId: z.string(),
  /** Redacted output. Secret values never appear here. */
  content: z.string(),
  state: z.enum(["complete", "error"]).default("complete"),
  outcome: z.enum(["ok", "denied", "cancelled"]).default("ok"),
});

/** Server-rendered Approval card reference (rendered from `ApprovalStore`, never from Model output). */
export const ApprovalCardPart = z.object({
  type: z.literal("approval"),
  approvalId: Id,
  /** M5: slug of the Bot that owns the Approval when another Bot raised it (delegated work). */
  bot: z.string().optional(),
});
/** Masked `request_secret` card reference. Carries no value. */
export const SecretRequestPart = z.object({ type: z.literal("secret-request"), requestId: Id });

export const MessagePart = z.discriminatedUnion("type", [
  TextPart,
  ThinkingPart,
  ToolCallPart,
  ToolResultPart,
  ApprovalCardPart,
  SecretRequestPart,
]);
export type MessagePart = z.infer<typeof MessagePart>;

export const MessageRole = z.enum(["user", "assistant", "system"]);
export type MessageRole = z.infer<typeof MessageRole>;

export const ChatMessage = z.object({
  seq: z.number().int().optional(),
  hasOlder: z.boolean().optional(),
  hasNewer: z.boolean().optional(),
  id: Id,
  threadId: Id,
  role: MessageRole,
  parts: z.array(MessagePart),
  /** `intro` = Bot introduction (no message actions). */
  kind: z.enum(["normal", "intro"]).default("normal"),
  runId: z.string().nullable().default(null),
  /** `waiting` = sent while the Bot works and not read yet (shows `Waiting…`). */
  delivery: MessageDelivery.default("sent"),
  /** At most one for each author. A Reaction from a newer server must not break the list of messages. */
  reactions: z.array(Reaction).optional().catch(undefined),
  createdAt: Timestamp,
});
export type ChatMessage = z.infer<typeof ChatMessage>;

export const ChatThread = z.object({
  id: Id,
  botId: Id,
  title: z.string().max(200).nullable(),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type ChatThread = z.infer<typeof ChatThread>;

/** The single default chat thread id of a 1:1 chat with one Bot (Phase 1: one thread per Bot). */
export const DEFAULT_THREAD_ID = "main";

export function messageText(message: Pick<ChatMessage, "parts">): string {
  return message.parts
    .filter((p): p is z.infer<typeof TextPart> => p.type === "text")
    .map((p) => p.content)
    .join("");
}

/** The incoming email that this message shows as a card. */
export function emailOf(parts: readonly MessagePart[]): IncomingEmail | null {
  for (const p of parts) if (p.type === "text" && p.email) return p.email;
  return null;
}

/** Worked Trace status mapping from TanStack tool state (chat.md "Tool State to Trace Status"). */
export type TraceStatus = "running" | "pending" | "error" | "denied" | "stopped" | undefined;

export function traceStatus(
  state: ToolCallState,
  result?: { state?: "complete" | "error"; outcome?: "ok" | "denied" | "cancelled" },
): TraceStatus {
  if (result?.outcome === "denied") return "denied";
  if (result?.outcome === "cancelled") return "stopped";
  if (state === "error" || result?.state === "error") return "error";
  switch (state) {
    case "awaiting-input":
    case "input-streaming":
    case "input-complete":
    case "approval-responded":
      return "running";
    case "approval-requested":
      return "pending";
    case "complete":
      return undefined;
  }
}

/** `Worked for 1m 12s` label. */
export function workedForLabel(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `Worked for ${m}m ${s}s` : `Worked for ${s}s`;
}
