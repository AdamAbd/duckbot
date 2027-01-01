import {
  BotRuns,
  CHAT_PING,
  CHAT_PONG,
  CHAT_PING_MS,
  CodingOutputChunk,
  CodingRun,
  ConversationKind,
  ConversationSummary,
  ChatMessage,
  GroupState,
  ChannelState,
  ThreadDetail,
  MessageReactions,
  TurnState,
  TurnStatus,
  WorkStep,
} from "@duckbot/domain";
import { z } from "zod";

/**
 * WebSocket frame protocol between a Surface and one `BotAgent` DO.
 *
 * Transport: `GET /api/bots/:bot/ws` upgrade (cookie on web; `?ticket=` from
 * `POST /api/bots/:bot/ws-ticket` for bearer clients). One socket per open chat. The DO uses the
 * hibernatable WebSocket of the `agents` SDK; the `agents` protocol frames (`cf_agent_*`) are
 * switched off, so every frame below is the whole protocol.
 *
 * Client -> server (text frames, JSON). Encoded exactly like `@tanstack/ai-client` `webSocket()`:
 *   1. `RunFrame`: an AG-UI `RunAgentInput` (`threadId`, `runId`, `messages`, `tools`, `context`,
 *      optional `parentRunId`, `resume`, `forwardedProps`). The server reads only the newest user
 *      message from `messages`; history comes from DO SQLite (server is the source of truth).
 *      - New message while a turn works = steer: stored as `waiting` (shows `Waiting…`), read by
 *        the Bot before its next step (`duckbot.steer-read`). Never a queue, never a new turn.
 *      - `resume` (useChat `resolveInterrupts`): answers Approvals. The server resolves them in
 *        `ApprovalStore` first, broadcasts `duckbot.approval-updated`, then continues the run.
 *      - `forwardedProps.duckbot = { action: "retry" }` replaces the last Bot reply;
 *        `{ action: "edit", messageId }` changes the last User message (text from `messages`).
 *      - `forwardedProps.duckbotQuote`: the `Quote` of a new or edited message. An edit without it removes the Quote.
 *   2. `AbortFrame`: `{ type: "abort", runId }` stops that turn from any Surface.
 *   3. `SyncFrame`: `{ type: "duckbot.sync", runId, afterSeq }` replays buffered chunks of an active
 *      turn as `duckbot.run-chunk` (after reconnect or on a second Surface).
 *
 * Server -> client (text frames, JSON):
 *   1. AG-UI stream chunks from TanStack AI `chat()` (`RUN_STARTED`, `TEXT_MESSAGE_CONTENT`,
 *      `TOOL_CALL_*`, `RUN_FINISHED` with `outcome.interrupts`, `RUN_ERROR`, ...). Only to the
 *      socket that started the run. Secret values are redacted before any chunk leaves the DO.
 *   2. Duck Bot sync events as AG-UI `CUSTOM` chunks `{ type: "CUSTOM", name, value }` with the
 *      names in `DUCKBOT_EVENTS`, broadcast to every socket of the Bot (web, Desktop, mobile).
 *      Other sockets receive the run as `duckbot.run-chunk` `{ runId, seq, chunk }`.
 *   On connect the server sends `duckbot.hello` `{ activeTurns }`; send a `SyncFrame` for each.
 */

export const AbortFrame = z.object({ type: z.literal("abort"), runId: z.string() });
export type AbortFrame = z.infer<typeof AbortFrame>;

/** Minimal structural check of an AG-UI RunAgentInput; full validation happens server-side. */
export const RunFrame = z
  .object({
    threadId: z.string().min(1).max(128),
    runId: z.string().min(1).max(128),
    parentRunId: z.string().optional(),
    messages: z.array(z.object({ id: z.string(), role: z.string() }).loose()),
    tools: z.array(z.unknown()),
    context: z.array(z.unknown()),
    forwardedProps: z.record(z.string(), z.unknown()).optional(),
    resume: z.array(z.unknown()).optional(),
  })
  .loose();
export type RunFrame = z.infer<typeof RunFrame>;

export const SyncFrame = z.object({
  type: z.literal("duckbot.sync"),
  runId: z.string().min(1).max(128),
  afterSeq: z.number().int().min(0).default(0),
});
export type SyncFrame = z.infer<typeof SyncFrame>;

export function syncFrame(runId: string, afterSeq = 0): string {
  return JSON.stringify({ type: "duckbot.sync", runId, afterSeq });
}

/** `forwardedProps` for a retry RunFrame (the new reply replaces the earlier one). */
export const retryForwardedProps = () => ({ duckbot: { action: "retry" as const } });
/** `forwardedProps` for an edit RunFrame (only the last User message). */
export const editForwardedProps = (messageId: string) => ({ duckbot: { action: "edit" as const, messageId } });

export const DUCKBOT_EVENTS = {
  /** `{ threadId, messageId, removed? }` — a message was persisted, changed or removed; refetch messages. */
  threadUpdated: "duckbot.thread-updated",
  /** `TurnStatusValue` — one Worked Trace row: status, current step, failed count. */
  turnStatus: "duckbot.turn-status",
  /** `{ approvalId, status, runId }` — ApprovalStore confirmed a state. Render cards only from the store. */
  approvalUpdated: "duckbot.approval-updated",
  /** `{ requestId, runId }` — the Bot asks for a Secret (masked request_secret card). */
  secretRequested: "duckbot.secret-requested",
  /** `{ requestId }` — the User answered a request_secret card on a Surface; refetch that card. */
  secretUpdated: "duckbot.secret-updated",
  /** `{ threadId, step: WorkStep }` — a Worked Trace step was created or changed. */
  workStep: "duckbot.work-step",
  /** `{ runId, seq, chunk }` — an AG-UI chunk of a run started on another socket (or a replay). */
  runChunk: "duckbot.run-chunk",
  /** `{ activeTurns: TurnState[] }` — sent once on connect. */
  hello: "duckbot.hello",
  ringUpdated: "duckbot.ring-updated",
  /** `{ threadId, messageId, reactions }` — the reactions of one message changed; refetch messages. */
  reactionUpdated: "duckbot.reaction-updated",
  /** `{ threadId, runId, messageId, delivery: "waiting" }` — a message sent while the Bot works. */
  steer: "duckbot.steer",
  /** `{ threadId, runId, messageIds }` — the Bot read waiting messages (drop `Waiting…`). */
  steerRead: "duckbot.steer-read",
  /** `{ runId, code, message }` — a frame the server refused (for example edit not allowed). */
  error: "duckbot.error",
  /** `{ deskItemId }` — a Desk item was added or changed; refetch Desk. */
  deskUpdated: "duckbot.desk-updated",
  /** `{ kind, title, body, deskItemId, botId }` — show a toast (web and mobile). `openOnly` is only for an earlier Desktop app. Fixed sentences only. */
  notification: "duckbot.notification",
  /** `{ runId, threadId, seq, type, text, tool, at }` — live (redacted) Coding Agent Run output (M3). */
  codingOutput: "duckbot.coding-output",
  /** `{ run: CodingRun }` — a Coding Agent, terminal, or Skill script Run was created or changed (M3). */
  codingRun: "duckbot.coding-run",
  /** `{ groupId }` — M6: a Group changed (message, working Bot, Round Limit); refetch its state. Group socket only. */
  groupUpdated: "duckbot.group-updated",
  /** `{ channelId, threadId }` — M6: a Channel (threadId null) or one Thread changed. Channel socket only. */
  channelUpdated: "duckbot.channel-updated",
  /**
   * `{ kind, id, read? }` — M20: the summary of this Bot, Group, or Channel changed; refetch `GET /api/conversations`.
   * With `read`, only the read position changed: no refetch is necessary.
   */
  conversationUpdated: "duckbot.conversation-updated",
} as const;
export type DuckbotEventName = (typeof DUCKBOT_EVENTS)[keyof typeof DUCKBOT_EVENTS];

const ChatChange = z.object({
  previous: z.number().int().nonnegative(),
  position: z.number().int().nonnegative(),
  message: ChatMessage.optional(),
  turn: TurnState.optional(),
});
export const ThreadUpdatedValue = z.object({
  change: ChatChange.extend({ message: ChatMessage }).optional(),
  threadId: z.string(),
  messageId: z.string(),
  /** Retry and Edit: the replies that the server deleted, and their Turns. An old server does not send it. */
  removed: z.object({ messageIds: z.array(z.string()), runIds: z.array(z.string()) }).optional(),
});
export const TurnStatusValue = z.object({
  change: ChatChange.extend({ turn: TurnState }).optional(),
  runId: z.string(),
  threadId: z.string(),
  /** `waiting` = paused on an Approval until the User answers. */
  status: TurnStatus,
  /** Current step label while working (never thinking text). */
  step: z.string().nullable().default(null),
  /** Deterministic error badge count (`1 failed`). */
  failedSteps: z.number().int().min(0).default(0),
  origin: z.string(),
  parentRunId: z.string().nullable().default(null),
  startedAt: z.string(),
  endedAt: z.string().nullable().default(null),
  /** M5 Handoff: the Bot doing this work for the chat's Bot (Worked Trace `actor`). */
  actor: TurnState.shape.actor,
  problem: TurnState.shape.problem,
  /** The pictures of this Turn. After its end too, for example after `Make again`. */
  pictures: TurnState.shape.pictures,
});
export type TurnStatusValue = z.infer<typeof TurnStatusValue>;
export const ApprovalUpdatedValue = z.object({
  approvalId: z.string(),
  status: z.enum(["pending", "approved", "denied", "expired"]),
  runId: z.string().nullable().default(null),
});
export const SecretRequestedValue = z.object({ requestId: z.string(), runId: z.string().optional() });
export const SecretUpdatedValue = z.object({ requestId: z.string() });
export const WorkStepValue = z.object({ threadId: z.string(), step: WorkStep });
export const RunChunkValue = z.object({
  runId: z.string(),
  seq: z.number().int(),
  chunk: z.record(z.string(), z.unknown()),
});
export const HelloValue = z.object({
  activeTurns: z.array(TurnState).default([]),
  position: z.number().int().nonnegative().optional(),
  presence: z.boolean().optional(),
});

/** Only a server that advertises presence in hello understands these frames. */
export function startChatPings(socket: WebSocket): () => void {
  const timer = setInterval(() => {
    if (socket.readyState === 1) socket.send(CHAT_PING);
  }, CHAT_PING_MS);
  return () => clearInterval(timer);
}
export const ReactionUpdatedValue = MessageReactions.extend({ threadId: z.string() });
export const SteerValue = z.object({
  threadId: z.string(),
  runId: z.string(),
  messageId: z.string(),
  delivery: z.literal("waiting"),
});
export const SteerReadValue = z.object({ threadId: z.string(), runId: z.string(), messageIds: z.array(z.string()) });
export const ErrorValue = z.object({ runId: z.string().optional(), code: z.string(), message: z.string() });
export const DeskUpdatedValue = z.object({ deskItemId: z.string() });
export const NotificationValue = z.object({
  kind: z.string(),
  title: z.string(),
  body: z.string(),
  deskItemId: z.string(),
  /** The notification must have no answer buttons: the User must see the values in Desk first. */
  openOnly: z.boolean().optional(),
  botId: z.string(),
});
export type NotificationValue = z.infer<typeof NotificationValue>;
export const CodingOutputValue = CodingOutputChunk.extend({ threadId: z.string().nullable() });
export type CodingOutputValue = z.infer<typeof CodingOutputValue>;
export const CodingRunValue = z.object({ run: CodingRun });
const positions = { ...ChatChange.pick({ previous: true, position: true }).shape, handoffBot: z.string().optional() };
export const GroupUpdatedValue = z.object({
  groupId: z.string(),
  change: GroupState.extend(positions).optional().catch(undefined),
});
export const ChannelUpdatedValue = z.object({
  channelId: z.string(),
  threadId: z.string().nullable(),
  change: ChannelState.extend({ ...positions, details: z.array(ThreadDetail) })
    .optional()
    .catch(undefined),
});
export const ConversationUpdatedValue = z.object({
  summary: ConversationSummary.optional(),
  kind: ConversationKind,
  id: z.string(),
  /** The new read position, when nothing else changed. An old server does not send it. */
  read: z.object({ readAt: z.string().nullable(), unread: z.number().int().min(0) }).optional(),
});
export type ConversationUpdatedValue = z.infer<typeof ConversationUpdatedValue>;

/** Typed Duck Bot event, parsed from a CUSTOM chunk. */
export type DuckbotEvent =
  | { name: typeof DUCKBOT_EVENTS.ringUpdated; value: BotRuns }
  | { name: typeof DUCKBOT_EVENTS.threadUpdated; value: z.infer<typeof ThreadUpdatedValue> }
  | { name: typeof DUCKBOT_EVENTS.turnStatus; value: TurnStatusValue }
  | { name: typeof DUCKBOT_EVENTS.approvalUpdated; value: z.infer<typeof ApprovalUpdatedValue> }
  | { name: typeof DUCKBOT_EVENTS.secretRequested; value: z.infer<typeof SecretRequestedValue> }
  | { name: typeof DUCKBOT_EVENTS.secretUpdated; value: z.infer<typeof SecretUpdatedValue> }
  | { name: typeof DUCKBOT_EVENTS.workStep; value: z.infer<typeof WorkStepValue> }
  | { name: typeof DUCKBOT_EVENTS.runChunk; value: z.infer<typeof RunChunkValue> }
  | { name: typeof DUCKBOT_EVENTS.hello; value: z.infer<typeof HelloValue> }
  | { name: typeof DUCKBOT_EVENTS.reactionUpdated; value: z.infer<typeof ReactionUpdatedValue> }
  | { name: typeof DUCKBOT_EVENTS.steer; value: z.infer<typeof SteerValue> }
  | { name: typeof DUCKBOT_EVENTS.steerRead; value: z.infer<typeof SteerReadValue> }
  | { name: typeof DUCKBOT_EVENTS.error; value: z.infer<typeof ErrorValue> }
  | { name: typeof DUCKBOT_EVENTS.deskUpdated; value: z.infer<typeof DeskUpdatedValue> }
  | { name: typeof DUCKBOT_EVENTS.notification; value: NotificationValue }
  | { name: typeof DUCKBOT_EVENTS.codingOutput; value: CodingOutputValue }
  | { name: typeof DUCKBOT_EVENTS.codingRun; value: z.infer<typeof CodingRunValue> }
  | { name: typeof DUCKBOT_EVENTS.groupUpdated; value: z.infer<typeof GroupUpdatedValue> }
  | { name: typeof DUCKBOT_EVENTS.channelUpdated; value: z.infer<typeof ChannelUpdatedValue> }
  | { name: typeof DUCKBOT_EVENTS.conversationUpdated; value: ConversationUpdatedValue };

const EVENT_SCHEMAS: Record<string, z.ZodType> = {
  [DUCKBOT_EVENTS.threadUpdated]: ThreadUpdatedValue,
  [DUCKBOT_EVENTS.turnStatus]: TurnStatusValue,
  [DUCKBOT_EVENTS.approvalUpdated]: ApprovalUpdatedValue,
  [DUCKBOT_EVENTS.secretRequested]: SecretRequestedValue,
  [DUCKBOT_EVENTS.secretUpdated]: SecretUpdatedValue,
  [DUCKBOT_EVENTS.workStep]: WorkStepValue,
  [DUCKBOT_EVENTS.runChunk]: RunChunkValue,
  [DUCKBOT_EVENTS.hello]: HelloValue,
  [DUCKBOT_EVENTS.ringUpdated]: BotRuns,
  [DUCKBOT_EVENTS.reactionUpdated]: ReactionUpdatedValue,
  [DUCKBOT_EVENTS.steer]: SteerValue,
  [DUCKBOT_EVENTS.steerRead]: SteerReadValue,
  [DUCKBOT_EVENTS.error]: ErrorValue,
  [DUCKBOT_EVENTS.deskUpdated]: DeskUpdatedValue,
  [DUCKBOT_EVENTS.notification]: NotificationValue,
  [DUCKBOT_EVENTS.codingOutput]: CodingOutputValue,
  [DUCKBOT_EVENTS.codingRun]: CodingRunValue,
  [DUCKBOT_EVENTS.groupUpdated]: GroupUpdatedValue,
  [DUCKBOT_EVENTS.channelUpdated]: ChannelUpdatedValue,
  [DUCKBOT_EVENTS.conversationUpdated]: ConversationUpdatedValue,
};

/** Only a Duck Bot CUSTOM frame can signal an unknown change. */
export function isDuckbotFrame(frame: unknown): boolean {
  if (typeof frame !== "string" || frame === CHAT_PONG) return false;
  try {
    const custom = DuckbotCustomFrame.pick({ type: true, name: true }).safeParse(JSON.parse(frame));
    return custom.success && custom.data.name.startsWith("duckbot.");
  } catch {
    return false;
  }
}

/** Parse a server frame (string or object) into a typed Duck Bot event, or null. */
export function parseDuckbotEvent(frame: unknown): DuckbotEvent | null {
  let value: unknown = frame;
  if (typeof frame === "string") {
    try {
      value = JSON.parse(frame);
    } catch {
      return null;
    }
  }
  const custom = DuckbotCustomFrame.safeParse(value);
  if (!custom.success) return null;
  const schema = EVENT_SCHEMAS[custom.data.name];
  if (!schema) return null;
  const parsed = schema.safeParse(custom.data.value);
  return parsed.success ? ({ name: custom.data.name, value: parsed.data } as DuckbotEvent) : null;
}

export const DuckbotCustomFrame = z.object({
  type: z.literal("CUSTOM"),
  name: z.string(),
  value: z.unknown(),
});
export type DuckbotCustomFrame = z.infer<typeof DuckbotCustomFrame>;

export function customFrame(name: DuckbotEventName, value: unknown): string {
  return JSON.stringify({ type: "CUSTOM", name, value, timestamp: Date.now() });
}

/** Server-side guard: classify a raw inbound text frame without trusting it. */
export function classifyClientFrame(
  data: string,
): { kind: "abort"; runId: string } | { kind: "run"; input: RunFrame } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return null;
  }
  const abort = AbortFrame.safeParse(parsed);
  if (abort.success) return { kind: "abort", runId: abort.data.runId };
  const run = RunFrame.safeParse(parsed);
  return run.success ? { kind: "run", input: run.data } : null;
}
