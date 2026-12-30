import { z } from "zod";
import { ModelSlot, ModelVendor } from "./brain";
import { Id, Timestamp } from "./ids";
import { PictureViews } from "./pictures";
import { ActionClass } from "./policy";
import { RunOrigin } from "./proactivity";
import { CodingAgent } from "./vendor-policy";

/**
 * Work turn state and the Worked Trace (chat.md "Worked Trace"). One Bot work turn has exactly
 * one Worked Trace row. The row shows the current step while the Bot works and folds to
 * `Worked for <time>` when the turn ends. Steps are plain sentences; Advanced Mode can also
 * show the redacted input and output of a step. Thinking text never appears in a step label.
 */

/** Turn status. `waiting` = paused on an Approval (or a Secret request) until the User answers. */
export const TurnStatus = z.enum(["working", "waiting", "done", "stopped", "failed"]);
export type TurnStatus = z.infer<typeof TurnStatus>;

export const WorkStepStatus = z.enum(["running", "pending", "done", "error", "denied", "stopped"]);
export type WorkStepStatus = z.infer<typeof WorkStepStatus>;

export const WorkStepKind = z.enum(["model", "tool", "approval", "secret-request", "failover", "notice"]);
export type WorkStepKind = z.infer<typeof WorkStepKind>;

/** One step of a Worked Trace. Labels are deterministic sentences built by the harness. */
export const WorkStep = z.object({
  id: Id,
  runId: Id,
  kind: WorkStepKind,
  /** Plain sentence, for example `Checking Gmail`. Never thinking text, never Secret values. */
  label: z.string().max(200),
  status: WorkStepStatus,
  toolCallId: z.string().nullable().default(null),
  toolName: z.string().nullable().default(null),
  actionClass: ActionClass.nullable().default(null),
  /** Advanced Mode only: redacted, size-capped JSON input. */
  input: z.string().nullable().default(null),
  /** Advanced Mode only: redacted, size-capped output or error text. In a
   * `failover` or `notice` step: a `StandInModel` as JSON. */
  output: z.string().nullable().default(null),
  /** Why a `failover` step came: `model_stopped`, or null. In other steps, the error code when `status` is `error` (for example `tool_error`, `policy_denied`). */
  errorCode: z.string().nullable().default(null),
  approvalId: z.string().nullable().default(null),
  startedAt: Timestamp,
  endedAt: Timestamp.nullable().default(null),
});
export type WorkStep = z.infer<typeof WorkStep>;

/** Why a turn needs the User. The Error Card gets its one button from it (chat.md "Other Designed States"). */
export const TurnProblem = z.discriminatedUnion("code", [
  /** The key is missing, or the vendor refused it. `vendor`: the provider to open in Settings. */
  z.object({ code: z.literal("model_key"), vendor: z.string().nullable() }),
  /** The server could not use its own AI Gateway. The key of the User is not the problem. */
  z.object({ code: z.literal("model_server") }),
  /**
   * The vendor does not have the Model of this Model Slot any more. `day`: when it stopped, if Duck Bot knows it. A Turn that
   * the Backup Model finished has this problem too.
   */
  z.object({
    code: z.literal("model_stopped"),
    vendor: ModelVendor,
    model: z.string(),
    slot: ModelSlot,
    day: z.string().nullable(),
  }),
  /**
   * `removed`: the computer of the selected Coding Agent is not in the account now. A Turn that a BYOK Model finished
   * has this problem too. `changed`: the project of the message is on a different computer, so nothing started.
   */
  z.object({
    code: z.literal("agent_computer"),
    agent: CodingAgent.nullable(),
    reason: z.enum(["removed", "changed", "off"]),
  }),
  /** The sign-in of the App expired. `app`: its toolkit slug. */
  z.object({ code: z.literal("app_sign_in"), app: z.string(), name: z.string() }),
  /** A custom MCP server gave no result. `server`: its id. `resetsAt`: only for a limit, when the vendor gave a time. */
  z.object({
    code: z.literal("mcp"),
    server: z.string(),
    name: z.string(),
    reason: z.enum(["sign-in", "not-connected", "limit"]),
    resetsAt: Timestamp.nullable(),
  }),
]);
export type TurnProblem = z.infer<typeof TurnProblem>;

/** The longest text of one User message in direct chat. */
export const MAX_USER_MESSAGE_CHARS = 32_000;

/** The id of a User message in direct chat. The run id of its frame is the idempotency key. */
export const userMessageId = (runId: string) => `usr_${runId}`;

/** One work turn (one Worked Trace row). */
export const TurnState = z.object({
  runId: Id,
  threadId: Id,
  origin: RunOrigin,
  status: TurnStatus,
  /** Label of the current step while working; null otherwise. */
  step: z.string().nullable().default(null),
  /** Number of failed steps: the deterministic error badge (`1 failed`). */
  failedSteps: z.number().int().min(0).default(0),
  /** The assistant message that holds this turn's output, when one exists. */
  assistantMessageId: z.string().nullable().default(null),
  /** The run this turn continues (Approval continuation or steer continuation). */
  parentRunId: z.string().nullable().default(null),
  startedAt: Timestamp,
  endedAt: Timestamp.nullable().default(null),
  steps: z.array(WorkStep).default([]),
  /** Absent from an older server. An older app reads a code that it does not know as no problem. */
  problem: TurnProblem.nullish().catch(null),
  /** The pictures that the Bot made in this turn, in order. */
  pictures: PictureViews,
  /**
   * M5 Handoff: the Bot that does delegated work shown in this thread (Worked Trace `actor`).
   * Null for the thread's own Bot.
   */
  actor: z
    .object({
      botId: Id,
      slug: z.string(),
      name: z.string(),
      character: z.enum(["chief-of-staff", "code-bot", "research-bot"]),
      delegationId: Id,
    })
    .nullable()
    .optional(),
});
export type TurnState = z.infer<typeof TurnState>;

/** Work of a Bot that did not end yet, in any thread (Work Panel). Stop takes its `runId`. */
export const ActiveWork = z.object({
  runId: Id,
  origin: RunOrigin,
  /** `waiting`: an Approval needs the User. */
  status: z.enum(["working", "waiting"]),
  /** Plain sentence of the current step. Never thinking text, never Secret values. */
  title: z.string().max(200),
  /** The Desktop or Computer of its Coding Agent Run. Null: the work has no such Run. */
  computerName: z.string().nullable(),
  startedAt: Timestamp,
});
export type ActiveWork = z.infer<typeof ActiveWork>;

/** `1 failed`, `2 failed`, or null. Bot prose never masks tool failures (harness.md §5). */
export function errorBadgeLabel(failedSteps: number): string | null {
  return failedSteps > 0 ? `${failedSteps} failed` : null;
}

/**
 * Chat actions a Surface sends in AG-UI `forwardedProps.duckbot` of a `RunFrame`
 * (packages/data/src/ws.ts). No action = a new User message.
 */
export const ChatAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("project"), desktopId: Id, folder: z.string().max(1024), readOnly: z.boolean() }),
  /** Retry the last Bot reply. The new reply replaces the earlier one (chat.md "Message Actions"). */
  z.object({ action: z.literal("retry") }),
  /** Edit the last User message, then answer it again. Only the last User message can change. */
  z.object({ action: z.literal("edit"), messageId: Id }),
]);
export type ChatAction = z.infer<typeof ChatAction>;

/** Delivery state of a User message sent while the Bot works (chat.md "Sending While the Bot Works"). */
export const MessageDelivery = z.enum(["sent", "waiting"]);
export type MessageDelivery = z.infer<typeof MessageDelivery>;

/** Loop and reliability guards (harness.md §1 "Loop and reliability guards"). */
export const LOOP_GUARDS = {
  /** The 6th consecutive identical tool call is blocked. */
  maxIdenticalCalls: 5,
  warnAtMs: 60_000,
  wrapUpAtMs: 3 * 60_000,
  removeToolsAtMs: 5 * 60_000,
  /** Tool output stored or shown is capped to this many characters. */
  maxToolOutputChars: 16_000,
} as const;

/** Elapsed label used in the working row: `12s`, `1m 05s`. */
export function elapsedLabel(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `${m}m ${String(s).padStart(2, "0")}s` : `${s}s`;
}
