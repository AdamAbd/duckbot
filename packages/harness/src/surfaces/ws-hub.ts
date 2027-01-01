import type { Connection } from "agents";
import {
  CHAT_PING,
  CHAT_PONG,
  ChatAction,
  MAX_USER_MESSAGE_CHARS,
  Quote,
  SESSION_ENDED_CLOSE_CODE,
} from "@duckbot/domain";
import { chatParamsFromRequestBody, decodeWsFrame, encodeWsFrame, EventType, type StreamChunk } from "@tanstack/ai";

/**
 * WebSocket frame handling for the chat socket (protocol: packages/data/src/ws.ts).
 * Inbound frames use the `@tanstack/ai` WS encoding (AG-UI RunAgentInput or `{type:"abort"}`),
 * so `@tanstack/ai-client` `webSocket()` works unchanged on every Surface.
 */

export interface ResumeFrameItem {
  interruptId: string;
  status: "resolved" | "cancelled";
  payload?: { approved?: boolean; editedArgs?: unknown };
}

export type ParsedFrame =
  | {
      kind: "run";
      threadId: string;
      runId: string;
      parentRunId?: string;
      /** Newest User text. Empty for a resume frame or a retry. */
      text: string;
      /** AG-UI `resume`: answers to interrupts (Approvals). */
      resume?: ResumeFrameItem[];
      /** `forwardedProps.duckbot`: retry or edit. */
      action?: ChatAction;
      /** `forwardedProps.duckbotQuote`: what the message replies to. */
      quote?: Quote;
    }
  | { kind: "abort"; runId: string }
  | { kind: "sync"; runId: string; afterSeq: number }
  /** `runId`: the message that the server refuses. */
  | { kind: "invalid"; reason: string; runId?: string };

/** Names of the Duck Bot sync events (mirror of `DUCKBOT_EVENTS` in @duckbot/data). */
export const SYNC_EVENTS = {
  threadUpdated: "duckbot.thread-updated",
  turnStatus: "duckbot.turn-status",
  approvalUpdated: "duckbot.approval-updated",
  secretRequested: "duckbot.secret-requested",
  secretUpdated: "duckbot.secret-updated",
  workStep: "duckbot.work-step",
  runChunk: "duckbot.run-chunk",
  hello: "duckbot.hello",
  ringUpdated: "duckbot.ring-updated",
  /** The reactions of one message changed. Value `{ threadId, messageId, reactions }`. */
  reactionUpdated: "duckbot.reaction-updated",
  steer: "duckbot.steer",
  steerRead: "duckbot.steer-read",
  error: "duckbot.error",
  deskUpdated: "duckbot.desk-updated",
  notification: "duckbot.notification",
  codingOutput: "duckbot.coding-output",
  codingRun: "duckbot.coding-run",
  /** M6: a Group changed (message, working Bot, Round Limit). Refetch `GET /api/groups/:id/state`. */
  groupUpdated: "duckbot.group-updated",
  /** M6: a Channel or one of its Threads changed. Value `{ threadId }` (null: the Channel view). */
  channelUpdated: "duckbot.channel-updated",
  /**
   * The summary of this conversation changed (no content). Refetch `GET /api/conversations`. With `read`
   * (`readAt`, `unread`), only the read position changed.
   */
  conversationUpdated: "duckbot.conversation-updated",
} as const;

/** Client frame that asks for the buffered chunks of an active turn (reconnect / resume). */
export const SYNC_FRAME_TYPE = "duckbot.sync";

const MAX_FRAME_BYTES = 256 * 1024;

function textOf(message: unknown): string {
  if (!message || typeof message !== "object") return "";
  const m = message as { content?: unknown; parts?: unknown };
  if (typeof m.content === "string") return m.content;
  const parts = Array.isArray(m.parts) ? m.parts : Array.isArray(m.content) ? m.content : [];
  return parts
    .map((p) => {
      if (!p || typeof p !== "object") return "";
      const part = p as { type?: string; content?: unknown; text?: unknown };
      if (part.type !== "text") return "";
      return typeof part.content === "string" ? part.content : typeof part.text === "string" ? part.text : "";
    })
    .join("");
}

/** Parse one client frame. Only the newest user message is used; history comes from SQLite. */
export async function parseClientFrame(data: string | ArrayBuffer): Promise<ParsedFrame> {
  if (typeof data !== "string") return { kind: "invalid", reason: "binary" };
  if (data.length > MAX_FRAME_BYTES) return { kind: "invalid", reason: "too_large" };
  let frame;
  try {
    const raw = JSON.parse(data) as { type?: unknown; runId?: unknown; afterSeq?: unknown };
    if (raw && raw.type === SYNC_FRAME_TYPE) {
      if (typeof raw.runId !== "string" || raw.runId.length > 128) return { kind: "invalid", reason: "schema" };
      const afterSeq = typeof raw.afterSeq === "number" && Number.isInteger(raw.afterSeq) ? raw.afterSeq : 0;
      return { kind: "sync", runId: raw.runId, afterSeq };
    }
    frame = decodeWsFrame(data);
  } catch {
    return { kind: "invalid", reason: "json" };
  }
  if (frame.kind === "abort") return { kind: "abort", runId: frame.runId };
  try {
    const input = frame.input as { resume?: unknown; forwardedProps?: { duckbot?: unknown; duckbotQuote?: unknown } };
    const params = await chatParamsFromRequestBody(frame.input);
    const lastUser = [...params.messages].reverse().find((m) => m.role === "user");
    const text = textOf(lastUser).trim();
    const resume = parseResume(input.resume);
    let action: ChatAction | undefined;
    if (input.forwardedProps?.duckbot !== undefined) {
      const parsed = ChatAction.safeParse(input.forwardedProps.duckbot);
      if (!parsed.success) return { kind: "invalid", reason: "action", runId: params.runId };
      action = parsed.data;
    }
    // The message goes to the Bot also with a Quote that this version does not know.
    const quote = Quote.safeParse(input.forwardedProps?.duckbotQuote).data;
    if (text.length > MAX_USER_MESSAGE_CHARS) return { kind: "invalid", reason: "too_long", runId: params.runId };
    if (!text && !resume && action?.action !== "retry") return { kind: "invalid", reason: "empty" };
    return {
      kind: "run",
      threadId: params.threadId,
      runId: params.runId,
      ...(params.parentRunId ? { parentRunId: params.parentRunId } : {}),
      text,
      ...(resume ? { resume } : {}),
      ...(action ? { action } : {}),
      ...(quote ? { quote } : {}),
    };
  } catch {
    return { kind: "invalid", reason: "schema" };
  }
}

function parseResume(value: unknown): ResumeFrameItem[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const out: ResumeFrameItem[] = [];
  for (const item of value.slice(0, 50)) {
    const i = item as { interruptId?: unknown; status?: unknown; payload?: unknown };
    if (typeof i?.interruptId !== "string" || (i.status !== "resolved" && i.status !== "cancelled")) continue;
    const payload = (i.payload && typeof i.payload === "object" ? i.payload : {}) as {
      approved?: unknown;
      editedArgs?: unknown;
    };
    out.push({
      interruptId: i.interruptId.slice(0, 200),
      status: i.status,
      payload: {
        ...(typeof payload.approved === "boolean" ? { approved: payload.approved } : {}),
        ...(payload.editedArgs !== undefined ? { editedArgs: payload.editedArgs } : {}),
      },
    });
  }
  return out.length > 0 ? out : undefined;
}

export function encodeChunk(chunk: StreamChunk): string {
  return encodeWsFrame(chunk, undefined);
}

/** A Duck Bot sync event as an AG-UI CUSTOM chunk (ignored by stock TanStack clients). */
export function encodeSyncEvent(name: string, value: Record<string, unknown>): string {
  return encodeChunk({ type: EventType.CUSTOM, name, value, timestamp: Date.now() } as StreamChunk);
}

/** The Worker sets it on the request that opens a socket. A client cannot: the Worker makes that request itself. */
export const SESSION_HEADER = "x-duckbot-session";
const sessionTag = (sessionId: string) => `session:${sessionId}`;

/** Tags of a new socket (`getConnectionTags`). A tag stays while the Durable Object hibernates. */
export function sessionTags(request: Request): string[] {
  const sessionId = request.headers.get(SESSION_HEADER);
  return sessionId ? [sessionTag(sessionId)] : [];
}

interface SocketHost {
  getConnections(tag?: string): Iterable<{ close(code: number, reason: string): void }>;
}

/** `Delete account`: all sessions of the User ended. */
export function closeAllSockets(host: SocketHost): void {
  for (const connection of host.getConnections()) connection.close(SESSION_ENDED_CLOSE_CODE, "Logged out");
}

/** The User logged out these sessions. Only their sockets close: a Run continues. */
export function closeSessionSockets(host: SocketHost, sessionIds: readonly string[]): void {
  for (const id of sessionIds)
    for (const connection of host.getConnections(sessionTag(id)))
      connection.close(SESSION_ENDED_CLOSE_CODE, "Logged out");
}

/** Install the one response pair for this object before advertising it in hello. */
export function trackChat(ctx: DurableObjectState, connection: Connection): void {
  ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(CHAT_PING, CHAT_PONG));
  connection.setState({ connectedAt: Date.now() });
}

/** Hidden tabs can run timers only once a minute. Allow two such ticks plus 30 seconds. */
export function hasLiveChat(ctx: DurableObjectState, connections: Iterable<Connection>): boolean {
  const cutoff = Date.now() - 150_000;
  for (const socket of connections) {
    // The close event can wait behind a Turn. A lost network can give no close event at all.
    if (socket.readyState !== 1) continue;
    const state = socket.state;
    const connectedAt = state && typeof state === "object" && "connectedAt" in state ? state.connectedAt : null;
    const last = ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? connectedAt;
    if (typeof last === "number" && last > cutoff) return true;
  }
  return false;
}
