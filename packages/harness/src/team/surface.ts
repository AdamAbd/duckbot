import {
  fileNameParts,
  MAX_PROMPT_FILES,
  withFileNames,
  type ChatFileState,
  type IncomingEmail,
  type PictureView,
  type PublishedReport,
  type SentChatFile,
  type SurfaceAuthor,
  type Quote,
  SurfaceProblem,
  SurfaceQuote,
  type SurfaceCard,
  type TurnProblem,
  PictureViews,
} from "@duckbot/domain";
import type { ChatFileStates } from "../turn/chat-files";
import { outsideText, surfaceQuoteNote } from "../turn/quotes";
import { reactionNote } from "../turn/reactions";
import type { StoredReaction } from "./surface-reactions";

/**
 * Surface Runs (M5, M6): a Bot works for a Surface other than its own 1:1 chat.
 *
 * - `delegation`: another Bot handed work over (`delegate_task`, `message_bot`).
 * - `group`: a reply in a Group (`GroupDO`).
 * - `channel`: a reply in a Channel Thread, or a Channel Trigger (`ChannelDO`).
 * - `messaging`: an external message in its own thread. Its Run counts as a Trigger.
 * - `email` (M8): an inbound email from an allowed sender (Worker `email()` handler). Its card and its answer show
 *   in the 1:1 chat, but the Run reads only its own emails.
 *
 * The caller asks the Bot's `BotAgent` to start a Surface Run. The Run is a normal background Run:
 * it counts against that Bot's daily Run budget, follows that Bot's own Policy, and raises
 * Approvals in that Bot's `ApprovalStore` (and on Desk). The Bot reports progress back with
 * `SurfaceRunEvent`s. Durable Object names come from session-resolved ids only.
 */

export type SurfaceKind = "delegation" | "group" | "channel" | "email" | "messaging";

export interface StartSurfaceRunInput {
  kind: SurfaceKind;
  /**
   * Run id chosen by the caller, so it can record the work before the Run starts. A messaging Run with the same
   * id starts one time only.
   */
  runId?: string;
  /** Delegation id, Group id, Channel id, or email thread id. */
  targetId: string;
  /** Thread of the receiving Bot that holds this work (history across turns). */
  threadId: string;
  /** What the Bot reads (stored as a User-role message in its thread). */
  prompt: string;
  /** Extra system prompt: who is in the Group, how to reply, hop limit. */
  systemPrompt: string;
  /** Plain JSON for the caller (Channel thread id, delegation chain). */
  meta: Record<string, unknown>;
  /**
   * `email` only: the Run and the card go to the chat of the Bot. `threadId` then only holds the earlier
   * messages of this email thread.
   */
  email?: IncomingEmail;
}

export interface StartSurfaceRunResult {
  status: "started" | "run-limit" | "paused";
  runId: string;
  /** An earlier delivery of the same message started this Run. This call started nothing. */
  repeated?: true;
}

type StoppedModel = Extract<TurnProblem, { code: "model_stopped" }>;

export type SurfaceRunEvent =
  | { type: "step"; runId: string; botId: string; step: string | null }
  /** The Bot read the files of the conversation. */
  | { type: "files"; runId: string; botId: string; states: ChatFileStates }
  /** The User pressed `Make again`, or a picture of the reply changed. */
  | { type: "pictures"; runId: string; botId: string; pictures: PictureView[] }
  | {
      type: "waiting";
      runId: string;
      botId: string;
      botSlug: string;
      /** Reply text so far (redacted). */
      text: string;
      approvalIds: string[];
      secretRequestIds?: string[];
      /** Reports that the last turn published. */
      reports?: PublishedReport[];
      /** Pictures that the last turn made. */
      pictures?: PictureView[];
      /** The vendor stopped the Main Model, and the Backup Model answers. */
      problem?: StoppedModel;
    }
  | { type: "approval"; runId: string; botId: string; approvalId: string; status: string }
  | {
      type: "ended";
      runId: string;
      botId: string;
      status: "done" | "stopped" | "failed";
      /** Final reply (redacted). Empty when the Bot said nothing. */
      text: string;
      failedSteps: number;
      /** The reply is only this emoji, and the Bot used no tool. */
      reaction?: string;
      /** The Run has steps for `Show steps`. */
      hasSteps?: boolean;
      hasHandoff?: boolean;
      /** `request_secret` cards of the last turn. The Run does not wait for them. */
      secretRequestIds?: string[];
      /** Reports that the last turn published. */
      reports?: PublishedReport[];
      /** Pictures that the last turn made. */
      pictures?: PictureView[];
      /** The vendor stopped the Model. With `done`, the Backup Model answered. */
      problem?: StoppedModel;
    };

/** `surface_runs.meta` of the receiving Bot (continuations after Approvals read it again). */
export interface StoredSurface {
  meta: Record<string, unknown>;
  systemPrompt: string;
}

/** What a Group, a Channel, or a delegating Bot implements to receive Surface Run events. */
export interface SurfaceRunListener {
  surfaceEvent(targetId: string, meta: Record<string, unknown>, event: SurfaceRunEvent): Promise<void>;
}

/**
 * Request Secret Cards and Report cards for the message of the Bot. `UserHub` has the name, the host, and
 * the status of a Secret request. D1 has the state of a Report link.
 */
export function resultCards(event: { secretRequestIds?: string[]; reports?: PublishedReport[] }): SurfaceCard[] {
  return [
    ...(event.secretRequestIds ?? []).map((requestId) => ({ type: "secret-request" as const, requestId })),
    ...(event.reports ?? []).map((report) => ({ type: "report" as const, ...report })),
  ];
}

/** The line of a message for the other Bots, with the ID that a Bot needs to edit a picture. */
export function withPictureIds(text: string, pictures: readonly PictureView[] = []): string {
  const ids = pictures.flatMap(({ file }) => (file ? [`[Picture ID: ${file.id}]`] : []));
  return [text, ...ids].filter(Boolean).join("\n");
}

/** The saved pictures of a message, for its view. */
export function savedPictures(saved: unknown): { pictures?: PictureView[] } {
  const pictures = PictureViews.parse(saved ?? undefined);
  return pictures?.length ? { pictures } : {};
}

/** The saved problem of a message, for its view. */
export function savedProblem(saved: unknown): { problem?: SurfaceProblem } {
  const problem = SurfaceProblem.safeParse(saved).data;
  return problem ? { problem } : {};
}

/** The problem of a Run, to save with its message. */
export function problemToSave(event: { botId: string; problem?: StoppedModel }): SurfaceProblem | null {
  return event.problem ? { botId: event.botId, reason: event.problem } : null;
}

/** The pictures of a message after a change, or `null` when it has none of them. */
export function changedPictures(saved: unknown, pictures: readonly PictureView[]): PictureView[] | null {
  const { pictures: before = [] } = savedPictures(saved);
  const next = before.flatMap((old) => {
    const now = pictures.find((p) => p.id === old.id);
    // The User closed the card. The event has each picture of the Run that is left.
    return now ? [now] : [];
  });
  return before.length > 0 && JSON.stringify(next) !== JSON.stringify(before) ? next : null;
}

const STOP_RETRY_MS = [500, 2_000];

/** A Durable Object that restarts refuses a call for a moment. A stop is safe to repeat, so try it again. */
export async function retryStop<T>(stop: () => Promise<T>): Promise<T> {
  for (const delay of STOP_RETRY_MS) {
    try {
      return await stop();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return stop();
}

/** First line of a reply, for Desk titles and notices. */
export function firstLine(text: string, max = 200): string {
  return (
    text
      .split("\n")
      .map((l) => l.trim())
      .find(Boolean)
      ?.slice(0, max) ?? ""
  );
}

export interface TranscriptLine {
  speaker: "User" | "Group" | "Channel" | { botName: string };
  text: string;
  files?: readonly SentChatFile[];
  /** The Bot answered after this message, so it does not read the files again. */
  answered?: boolean;
  /** Lines of Duck Bot about this message: its Quote and the reaction of the User. */
  notes?: readonly string[];
}

interface NotedMessage {
  id: string;
  author: SurfaceAuthor;
  text: string;
  quote?: SurfaceQuote | undefined;
}

/** What the notes need: who reads them, and the names of the other Bots. */
export interface NoteReader {
  botId: string;
  nameOf: (botId: string) => string;
}

/** The notes of a message that the Bot reads now. */
export function messageNotes(
  { quote }: Pick<NotedMessage, "quote">,
  reactions: readonly StoredReaction[] = [],
  { botId, nameOf }: NoteReader,
): string[] {
  const reaction = reactions.find((r) => r.author === "user");
  const otherBot = quote?.botId && quote.botId !== botId ? nameOf(quote.botId) : undefined;
  return [
    ...(reaction ? [reactionNote(reaction, "the message below")] : []),
    ...(quote ? [surfaceQuoteNote(quote, otherBot)] : []),
  ];
}

/** More new reactions than this on earlier messages do not help the Bot. */
const MAX_EARLIER_REACTIONS = 10;

/** One line for each new reaction of the User on an earlier message, which is not in the transcript. */
export function earlierReactionNotes(
  reactions: readonly StoredReaction[],
  messages: readonly NotedMessage[],
  { botId, nameOf }: NoteReader,
): string {
  return reactions
    .flatMap((reaction) => {
      const message = messages.find((m) => m.id === reaction.messageId);
      if (!message) return [];
      const start = `that starts with ${outsideText(firstLine(message.text))}`;
      const { author } = message;
      if (author.kind !== "bot") return [reactionNote(reaction, `their earlier message ${start}`)];
      if (author.botId === botId) return [reactionNote(reaction, `your earlier message ${start}`)];
      return [reactionNote(reaction, `the earlier message of the Bot ${outsideText(nameOf(author.botId))} ${start}`)];
    })
    .slice(-MAX_EARLIER_REACTIONS)
    .join("\n");
}

/** The Quote to save. The original message tells who wrote it. No original message here: no Quote. */
export function quoteToSave(
  quote: Quote | undefined,
  original: { authorKind: SurfaceAuthor["kind"]; botId: string | null } | undefined,
): SurfaceQuote | null {
  if (!quote || !original || original.authorKind === "system") return null;
  const { messageId, kind, text } = quote;
  if (original.authorKind === "user" || !original.botId) return { messageId, author: "user", kind, text };
  return { messageId, author: "bot", botId: original.botId, kind, text };
}

export function savedQuote(value: unknown): SurfaceQuote | null {
  return SurfaceQuote.safeParse(value).data ?? null;
}

export function sameQuote(a: SurfaceQuote | null, b: SurfaceQuote | null): boolean {
  return a?.messageId === b?.messageId && a?.kind === b?.kind && a?.text === b?.text;
}

/** A Bot never reacts to an Approval or a failure. */
export function canGetBotReaction(
  message: { authorKind: SurfaceAuthor["kind"]; cards: unknown } | undefined,
): message is { authorKind: "user" | "bot"; cards: unknown } {
  return message !== undefined && message.authorKind !== "system" && (message.cards as SurfaceCard[]).length === 0;
}

/**
 * The prompt of a Surface Run: `before`, the transcript, and `after`. Transcript lines have a speaker label,
 * newest last, capped in size. The Bot reads other speakers as plain text; only its own Policy decides
 * what it may do. The prompt also has the files that the Bot did not answer yet, the newest message first.
 */
export function surfacePrompt(
  lines: readonly TranscriptLine[],
  { before = [], after = "" }: { before?: readonly string[]; after?: string } = {},
  maxChars = 12_000,
): string {
  const files = [...lines]
    .reverse()
    .flatMap((line) => (line.answered ? [] : (line.files ?? [])))
    .slice(0, MAX_PROMPT_FILES);
  const read = new Set(files.map((f) => f.id));
  const out: (string | { id: string })[][] = [];
  let size = 0;
  for (const { speaker, text, files: attached = [], notes = [] } of [...lines].reverse()) {
    const label = typeof speaker === "string" ? speaker : `Bot ${outsideText(speaker.botName)}`;
    const start = [...notes, `${label}: `].join("\n");
    if (size + start.length + text.length > maxChars && out.length > 0) break;
    size += start.length + text.length + 1;
    // Each file shows in the line of its message, also when the text does not name it.
    const names = [
      ...fileNameParts(text, attached),
      ...attached.filter((f) => !f.at?.length).flatMap((file) => [text ? " " : "", file]),
    ];
    out.unshift([
      start,
      ...names.map((n) => (typeof n === "string" || read.has(n.id) ? n : `[attached file ${JSON.stringify(n.name)}]`)),
    ]);
  }
  const blocks = [...before.map((text) => [text]), out.flatMap((line, i) => (i ? ["\n", ...line] : line)), [after]];
  const parts = blocks
    .filter((block) => block.length > 0 && block[0] !== "")
    .flatMap((block, i) => (i ? ["\n\n", ...block] : block));
  return withFileNames(parts, files);
}

/** The new states of the files of a conversation. A file that a Bot read in full has no state. */
export function mergeFileStates(
  saved: Readonly<Record<string, ChatFileState>>,
  states: ChatFileStates,
): Record<string, ChatFileState> {
  return Object.fromEntries(
    Object.entries({ ...saved, ...states }).filter((entry): entry is [string, ChatFileState] => entry[1] !== null),
  );
}

/** The states of the files of one message, for its view. */
export function fileStatesOf(
  files: readonly SentChatFile[],
  saved: Readonly<Record<string, ChatFileState>>,
): { fileStates?: Record<string, ChatFileState> } {
  const states = files.flatMap(({ id }) => (saved[id] ? [[id, saved[id]] as const] : []));
  return states.length > 0 ? { fileStates: Object.fromEntries(states) } : {};
}
