import { useApprovals, useBots, type ChatFilePlace } from "@duckbot/data";
import { useNavigation } from "../../navigation";
import type { ChatFileState, MemberBot, SentChatFile, SurfaceAuthor, SurfaceCard, SurfaceWork } from "@duckbot/domain";
import { ChatMessage, ThreadCard, type DuckCharacter } from "@duckbot/ui";
import { useState, type ReactNode } from "react";
import { ApprovalBlock, useApprovalActions } from "../chat/approval-block";
import { ChatFilePreview, SentFiles, type PreviewFile } from "../chat/file-tiles";
import { ReportCard } from "../chat/report-card";
import { SecretRequestBlock } from "../chat/secret-card";
import { hm, useNowAt, useTimezone } from "../desk/shared";
import { botCharacter } from "./contacts";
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

export function memberIndex(members: readonly MemberBot[]): MemberIndex {
  return { byId: new Map(members.map((m) => [m.id, m])), bySlug: new Map(members.map((m) => [m.slug, m])) };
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

/** A message of the User: its files, and its text when it has one. */
export function UserMessage({
  place,
  text,
  files,
  states,
}: {
  place: ChatFilePlace;
  text: string;
  files: readonly SentChatFile[];
  states?: Readonly<Record<string, ChatFileState>> | undefined;
}) {
  const [preview, setPreview] = useState<PreviewFile | null>(null);
  return (
    <>
      <SentFiles place={place} files={files} states={states} onOpen={setPreview} />
      {text ? (
        <ChatMessage
          sender="user"
          text={text}
          fileNames={files.map(({ id, name, at = [] }) => ({ id, name, at }))}
          onOpenFile={(id) => setPreview(files.find((f) => f.id === id) ?? null)}
        />
      ) : null}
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
