import { useApprovals, useBots, useMe, useRunTurns, type ChatFilePlace } from "@duckbot/data";
import { useNavigation } from "../../navigation";
import {
  quoteOf,
  type ChatFileState,
  type MemberBot,
  type PictureView,
  type SentChatFile,
  type SurfaceAuthor,
  type SurfaceCard,
  type SurfaceProblem,
  type SurfaceQuote,
  type SurfaceReaction,
  type SurfaceWork,
} from "@duckbot/domain";
import {
  ChatMessage,
  ErrorCard,
  MessageActions,
  Quote,
  Spinner,
  ThreadCard,
  WorkedTrace,
  type DuckCharacter,
  type MessageAction,
  type MessageReaction,
} from "@duckbot/ui";
import { useState, type ReactNode } from "react";
import { ApprovalBlock, useApprovalActions } from "../chat/approval-block";
import { ChatFilePreview, SentFiles, type PreviewFile } from "../chat/file-tiles";
import { MadePictures } from "../chat/made-pictures";
import { messageActions, userMessageText } from "../chat/message-actions";
import { ProblemCard } from "../chat/problem-card";
import type { useSurfaceReactions } from "../chat/reaction-outbox";
import { ReportCard } from "../chat/report-card";
import type { ReadAloudAction } from "../chat/use-read-aloud";
import { SecretRequestBlock } from "../chat/secret-card";
import { hm, useNowAt, useTimezone } from "../desk/shared";
import { buildThread, isNothingToReportMessage } from "../chat/thread-model";
import { botCharacter, useBotTints } from "./contacts";
import { NEEDS_APPROVAL } from "../tasks/task-lines";
import { ProgressRow } from "./handoff";

/**
 * Parts shared by the Group (I3, I10) and Channel (I4, I5, I11) screens. Approval cards render
 * only from the `ApprovalStore` of the Bot that asked, and Request Secret Cards only from the record
 * in `UserHub` (never from Model output).
 */

export interface MemberIndex {
  byId: Map<string, MemberBot>;
  bySlug: Map<string, MemberBot>;
}

export function memberIndex(members: readonly MemberBot[], former: readonly MemberBot[] = []): MemberIndex {
  return {
    byId: new Map([...former, ...members].map((m) => [m.id, m])),
    bySlug: new Map(members.map((m) => [m.slug, m])),
  };
}

/** Header above a Bot bubble: duck, name, time. `null` for User and system lines. */
export function authorHeader(
  author: SurfaceAuthor,
  members: MemberIndex,
  at: string,
  timeZone: string,
): { name: string; character: DuckCharacter; meta: string } | null {
  if (author.kind !== "bot") return null;
  const bot = members.byId.get(author.botId);
  return { name: bot?.name ?? author.name ?? "Bot", character: botCharacter(bot), meta: hm(at, timeZone) };
}

/** The name in front of a Quote. */
export const quoteAuthor = (quote: SurfaceQuote, members: MemberIndex): string =>
  quote.author === "user" ? "You" : ((quote.botId && members.byId.get(quote.botId)?.name) ?? quote.name ?? "Bot");

/** A message of a Group, a Channel or a Thread. */
export interface SurfaceMessageData {
  id: string;
  author: SurfaceAuthor;
  text: string;
  attachments: readonly SentChatFile[];
  fileStates?: Readonly<Record<string, ChatFileState>> | undefined;
  quote?: SurfaceQuote | undefined;
  reactions?: readonly SurfaceReaction[] | undefined;
  pictures?: readonly PictureView[] | undefined;
  stepsOf?: string | undefined;
  createdAt: string;
}

/** The Bot can be out of the conversation. `undefined`: it is deleted. */
function useBotSlug(botId: string | undefined, members: MemberIndex): string | undefined {
  const bots = useBots().data;
  return botId && (members.byId.get(botId) ?? bots?.find((b) => b.id === botId))?.slug;
}

/** The Bot had nothing to say, or the User closed the only card of its message. */
export const isEmptyBotMessage = (
  m: Pick<SurfaceMessageData, "author" | "text" | "attachments" | "pictures">,
  cards: number,
) =>
  m.author.kind === "bot" &&
  (m.text === "" || isNothingToReportMessage(m.text)) &&
  cards + m.attachments.length + (m.pictures?.length ?? 0) === 0;

/** What the Message Actions of one Surface need. */
export interface SurfaceActions {
  /** An archived conversation is read-only: only `Copy`, `Read aloud` and `Show steps` stay. */
  archived: boolean;
  reactionsOf: ReturnType<typeof useSurfaceReactions>;
  /** Not for the opening messages in the Channel view: their Reply opens the Thread. */
  onReply: (quote: SurfaceQuote) => void;
  readAloud: ReadAloudAction;
  /** Goes to the original message. `undefined`: it does not show here. */
  linkTo?: ((messageId: string) => (() => void) | undefined) | undefined;
}

/** One message of the User or a Bot, with its actions. The screens draw the system lines and the cards. */
export function SurfaceMessage({
  place,
  message,
  members,
  timeZone,
  surface,
}: {
  place: ChatFilePlace;
  message: SurfaceMessageData;
  members: MemberIndex;
  timeZone: string;
  surface: SurfaceActions;
}) {
  const { id, author, text, attachments: files, quote, stepsOf } = message;
  const tintOf = useBotTints();
  const [stepsShown, setStepsShown] = useState(false);
  const botId = author.kind === "bot" ? author.botId : undefined;
  const bot = useBotSlug(botId, members);
  const steps = stepsOf && bot ? { bot, run: stepsOf } : undefined;
  const { reactions, picker } = surface.reactionsOf(id, message.reactions);
  const actions = messageActions({
    ...(surface.archived
      ? {}
      : {
          react: picker,
          onReply: (words) => {
            const next = quoteOf({ messageId: id, author: botId ? "bot" : "user", text, files }, words);
            if (next) surface.onReply({ ...next, ...(botId ? { botId } : {}) });
          },
        }),
    ...(botId ? { text, onReadAloud: surface.readAloud(bot, id) } : userMessageText(text, files)),
    steps: steps && { shown: stepsShown, onToggle: () => setStepsShown((shown) => !shown) },
  });
  if (!botId)
    return (
      <>
        {quote ? (
          <Quote
            text={quote.text}
            authorName={quoteAuthor(quote, members)}
            onSelect={surface.linkTo?.(quote.messageId)}
          />
        ) : null}
        <UserMessage
          place={place}
          text={text}
          files={files}
          states={message.fileStates}
          actions={actions}
          reactions={reactions}
        />
      </>
    );
  const header = authorHeader(author, members, message.createdAt, timeZone);
  const { pictures } = message;
  return (
    <>
      {pictures?.length ? (
        <>
          {header ? <ChatMessage sender="bot" text="" header={header} /> : null}
          <MadePictures bot={surface.archived ? undefined : bot} place={place} pictures={pictures} />
        </>
      ) : null}
      {pictures?.length && !text ? null : (
        <ChatMessage
          compact={place.startsWith("group:")}
          sender="bot"
          text={text}
          tint={tintOf(botId)}
          {...(header && !pictures?.length ? { header } : {})}
          actions={actions}
          reactions={reactions}
        />
      )}
      {steps && stepsShown ? <RunSteps {...steps} /> : null}
    </>
  );
}

/** `Show steps`: the steps of one ended Run. They load only on request. */
function RunSteps({ bot, run }: { bot: string; run: string }) {
  const turns = useRunTurns(bot, run);
  const mode = useMe().data?.user.advancedMode ? "advanced" : "simple";
  if (turns.isError)
    return (
      <ErrorCard
        title="Couldn't load the steps"
        description="Check your connection."
        onRetry={() => void turns.refetch()}
      />
    );
  if (!turns.data) return <Spinner />;
  const [item] = buildThread({
    // The text of the reply is in the bubble. An empty message gives the Run its place.
    messages: [
      {
        id: run,
        threadId: run,
        role: "assistant",
        kind: "normal",
        parts: [],
        runId: run,
        delivery: "sent",
        createdAt: new Date(0).toISOString(),
      },
    ],
    turns: turns.data,
    approvals: [],
    approvalStatus: {},
    overlay: [],
    everPersisted: new Set(),
    pending: [],
    readIds: new Set(),
    liveSecrets: {},
    mode,
    stopping: new Set(),
    runErrors: {},
    now: 0,
  });
  return item?.kind === "bot" && item.trace ? <WorkedTrace {...item.trace} mode={mode} defaultOpen /> : null;
}

/** A message of the User: its files, and its text when it has one. */
function UserMessage({
  place,
  text,
  files,
  states,
  actions,
  reactions,
}: {
  place: ChatFilePlace;
  text: string;
  files: readonly SentChatFile[];
  states?: Readonly<Record<string, ChatFileState>> | undefined;
  actions: readonly MessageAction[];
  reactions: readonly MessageReaction[];
}) {
  const [preview, setPreview] = useState<PreviewFile | null>(null);
  const tiles = <SentFiles place={place} files={files} states={states} onOpen={setPreview} />;
  return (
    <>
      {text ? tiles : null}
      {text ? (
        <ChatMessage
          compact={place.startsWith("group:")}
          sender="user"
          text={text}
          fileNames={files.map(({ id, name, at = [] }) => ({ id, name, at }))}
          onOpenFile={(id) => setPreview(files.find((f) => f.id === id) ?? null)}
          actions={actions}
          reactions={reactions}
        />
      ) : (
        <MessageActions sender="user" actions={actions} reactions={reactions} className="self-end">
          {tiles}
        </MessageActions>
      )}
      {preview ? (
        <ChatFilePreview key={preview.id} place={place} file={preview} onClose={() => setPreview(null)} />
      ) : null}
    </>
  );
}

export function useSurfaceTime() {
  const timeZone = useTimezone();
  return { timeZone, hm: (at: string) => hm(at, timeZone) };
}

function SurfaceApproval({ bot, approvalId, botName }: { bot: string; approvalId: string; botName: string }) {
  const approvals = useApprovals(bot, undefined, { pollId: approvalId });
  const actions = useApprovalActions(bot);
  const approval = approvals.data?.find((a) => a.id === approvalId);
  const now = useNowAt(approval?.expiresAt);
  if (!approval) return null;
  return (
    <ApprovalBlock
      bot={bot}
      approval={approval}
      botName={botName}
      busy={actions.busy[approval.id] ?? null}
      error={actions.errors[approval.id] ?? null}
      onAnswer={(approved, answer) => actions.answer(approval.id, approved, answer)}
      now={now}
    />
  );
}

/** M7: a Task linked to this Thread. Opens the Task detail on the board. */
function TaskThreadCard({ taskId, title, bot }: { taskId: string; title: string; bot: string }) {
  const nav = useNavigation();
  // The Task's Bot need not be a member of this Channel: look it up among all Bots.
  const name = useBots().data?.find((b) => b.slug === bot)?.name ?? "Your Bot";
  return (
    <ThreadCard
      meta={`Task · ${name}`}
      title={title}
      primaryAction={{
        label: "Open task",
        onAction: () => nav.navigate({ pathname: "/tasks", search: { view: "board", task: taskId } }),
      }}
    />
  );
}

/** Cards of one message. The Round Limit card is drawn by the screen (it owns the actions). */
export function SurfaceCards({ cards, members }: { cards: readonly SurfaceCard[]; members: MemberIndex }): ReactNode {
  return cards.map((card) => {
    if (card.type === "approval")
      return (
        <SurfaceApproval
          key={card.approvalId}
          bot={card.bot}
          approvalId={card.approvalId}
          botName={members.bySlug.get(card.bot)?.name ?? "Your Bot"}
        />
      );
    if (card.type === "secret-request")
      return <SecretRequestBlock key={card.requestId} requestId={card.requestId} poll />;
    if (card.type === "report")
      return <ReportCard key={card.reportId} reportId={card.reportId} title={card.title} url={card.url} />;
    if (card.type === "task")
      return <TaskThreadCard key={card.taskId} taskId={card.taskId} title={card.title} bot={card.bot} />;
    return null;
  });
}

/** Why a Bot failed, or why its Backup Model answered. The line or the message above it names the Bot. */
export function SurfaceProblemCard({
  author,
  problem: { botId, reason },
  members,
}: {
  author: SurfaceAuthor;
  problem: SurfaceProblem;
  members: MemberIndex;
}) {
  const bot = useBotSlug(botId, members);
  if (!bot || reason.code !== "model_stopped") return null;
  const { vendor, model, slot, day } = reason;
  const backup = author.kind === "bot";
  return <ProblemCard bot={bot} problem={{ kind: "model-stopped", vendor, model, slot, day, backup }} />;
}

/** One progress row for each working Bot: the Bot, its work, and the time. */
export function WorkingLines({ working, members }: { working: readonly SurfaceWork[]; members: MemberIndex }) {
  return working.map((w) => {
    const bot = members.byId.get(w.botId);
    return (
      <ProgressRow
        key={w.runId}
        name={bot?.name ?? "A Bot"}
        character={botCharacter(bot)}
        step={w.status === "waiting" ? NEEDS_APPROVAL : w.step}
        startedAt={w.startedAt}
      />
    );
  });
}
