/**
 * Plain view models for chat components. Screens build these from TanStack AI messages with
 * `mapping.ts` (or by hand for introductions and demos). Components never see SDK objects.
 */
import type { AppLogoName, DuckCharacter } from "../../lib/types";

/** Trace line status (shadcn `TraceLine`): no status means done. Denied and stopped are not done. */
export type WorkStepStatus = "done" | "running" | "pending" | "error" | "denied" | "stopped";

export interface WorkStep {
  id: string;
  /** Plain sentence, for example `Checked Gmail`. */
  label: string;
  status: WorkStepStatus;
  /** Advanced Mode only: tool input and output shown in Code Blocks when the step opens. */
  input?: string;
  output?: string;
  /** Advanced Mode only: thinking text of the Bot just before this step. */
  thinkingBefore?: string;
}

/** Folded-row state of one Bot work turn. `failed` never folds its failed steps away. */
export type WorkedTraceState = "working" | "done" | "stopped" | "failed";

/** Who does delegated work: another Bot (duck) or a Coding Agent (logo). */
export type TraceActor =
  | { kind: "bot"; name: string; character: DuckCharacter }
  | { kind: "agent"; name: string; logo: AppLogoName };

export interface WorkedTraceData {
  state: WorkedTraceState;
  steps: readonly WorkStep[];
  /** Elapsed time of the turn in ms (Working: so far; Done/Stopped: total). */
  elapsedMs: number;
  /** Thinking text after the last step (Advanced Mode). */
  thinkingAfter?: string;
  actor?: TraceActor;
}

export type MessageSender = "user" | "bot";

export interface ChatAttachmentData {
  id: string;
  kind: "image" | "file";
  name: string;
  /** For example `PNG · 412 KB`. */
  meta?: string;
  /** Image thumbnail URL. */
  src?: string;
  /**
   * Draft files: `uploading`, `waiting` (no connection), and `error`. Sent files: `loading` (the picture comes),
   * `missing` = the Bot could not read the file, `partial` = the Bot read only the start of the text.
   */
  state?: "idle" | "uploading" | "waiting" | "error" | "loading" | "missing" | "partial";
  /** A sent picture did not come. Its tile keeps the size that it had, so the chat does not move. */
  lost?: boolean;
  /** Percentage of the bytes sent. Without it, the platform cannot tell, and the tile shows no number. */
  progress?: number;
}

/** Second line of a file: its state, or its type and size. */
export function attachmentNote({ state, meta, progress }: ChatAttachmentData): string | undefined {
  if (state === "uploading") return progress === undefined ? "Uploading…" : `Uploading ${progress}%`;
  if (state === "waiting") return "Waiting";
  if (state === "error") return "Couldn't upload";
  if (state === "missing") return "Not available";
  if (state === "partial") return "Read in part";
  return meta;
}

/** Second line of a picture that did not come. */
export function lostNote({ state }: ChatAttachmentData): string {
  return state === "missing" ? "Not available" : "Couldn't load";
}

/** A picture fills the tile. A picture that nobody can show gets the tile of a file, with its name. */
export function isPictureTile({ kind, src, state }: ChatAttachmentData): boolean {
  return kind === "image" && state !== "missing" && (src !== undefined || state === "loading");
}

/**
 * What a press on the tile does. `null`: the picture still loads. A file that the Bot could not read can still
 * open for the User.
 */
export function tileAction({ state }: ChatAttachmentData): "retry" | "open" | null {
  if (state === "error") return "retry";
  return state === "loading" ? null : "open";
}

export interface ChatMessageData {
  id: string;
  sender: MessageSender;
  /** Markdown for Bot messages, plain text for User messages. */
  text: string;
  /** Bot text still streaming. */
  streaming?: boolean;
  attachments?: readonly ChatAttachmentData[];
}

/** One Bot turn: Worked Trace, then the reply bubbles. */
export interface BotTurnData {
  id: string;
  trace?: WorkedTraceData;
  messages: readonly ChatMessageData[];
  /** A Bot message that never gets actions (introductions). */
  introduction?: boolean;
}
