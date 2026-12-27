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
  /** Sent files only: `missing` = the Bot could not read the file, `partial` = the Bot read only the start of the text. */
  state?: "idle" | "uploading" | "error" | "missing" | "partial";
}

/** Second line of a file: its state, or its type and size. */
export function attachmentNote({ state, meta }: ChatAttachmentData): string | undefined {
  if (state === "error") return "Couldn't upload";
  if (state === "missing") return "Not available";
  if (state === "partial") return "Read in part";
  return meta;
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
