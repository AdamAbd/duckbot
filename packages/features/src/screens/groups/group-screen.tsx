import { SurfaceHistoryList } from "../bots/surface-history";
import {
  useDeleteGroup,
  useGroupRoundActions,
  useGroupState,
  useGroups,
  usePostGroupMessage,
  useSurfaceLive,
  useUpdateGroup,
} from "@duckbot/data";
import { splitChatFiles, type GroupMessage, type GroupState, type GroupView, type SurfaceQuote } from "@duckbot/domain";
import {
  Box,
  ChatTurn,
  GroupBar,
  MessageSelection,
  RoundLimit,
  Spinner,
  SuggestionChips,
  Text,
  TopBar,
  type MessageListHandle,
  type MessageListItem,
} from "@duckbot/ui";
import { useCallback, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { AppPage } from "../../app/app-page";
import { NotFoundScreen, useDocumentTitle, useRouteParams } from "../../app/route-frame";
import { useNavigation } from "../../navigation";
import { copySelection } from "../chat/message-actions";
import { useReadAloud } from "../chat/use-read-aloud";
import { useOutbox, type Deliver } from "../chat/outbox";
import { useSurfaceReactions } from "../chat/reaction-outbox";
import { pairOf, useSeenMessages } from "../bots/contacts";
import { useHandoffRows } from "../bots/handoff";
import { ArchivedComposer, SurfaceComposer, type SurfaceComposerHandle } from "../bots/surface-composer";
import { SurfaceLoadError, SurfaceRefreshError, surfaceLoad } from "../bots/surface-load";
import { SurfaceMenu } from "../bots/surface-menu";
import { showError } from "../settings/parts";
import { WhoRepliesDialog } from "./who-replies-dialog";
import {
  SurfaceCards,
  SurfaceMessage,
  SurfaceProblemCard,
  isEmptyBotMessage,
  WorkingLines,
  memberIndex,
  quoteAuthor,
  useSurfaceTime,
} from "../bots/surface-parts";

/**
 * `/groups/$group` (I3, I10): a synchronous conversation between the User and several Bots, one
 * `GroupDO` per Group. `Who replies` in the menu sets the Responder Mode and the Round Limit. The
 * Round Limit card stops Bot-to-Bot loops.
 */

const draftKeyOf = (id: string) => `group.${id}`;
const placeOf = (id: string) => `group:${id}`;
const SELECTION_ACTIONS = [copySelection];

export function GroupScreen() {
  const { group = "" } = useRouteParams();
  return <GroupPage key={group} id={group} />;
}

function useDeliver(id: string): Deliver {
  const { mutateAsync } = usePostGroupMessage(id);
  return (message, idempotencyKey, quote) => {
    const { text, files } = splitChatFiles(message);
    return mutateAsync({ text, idempotencyKey, quote, ...(files.length > 0 ? { attachments: files } : {}) });
  };
}

/** The lead writes the words of the User, as it also selects who replies. */
const leadFirst = ({ members, leadBotId }: Pick<GroupView, "members" | "leadBotId">) =>
  [...members].sort((a, b) => Number(b.id === leadBotId) - Number(a.id === leadBotId)).map((m) => m.slug);

/** One page for all load states, so a Retry that works does not reset the Composer. */
function GroupPage({ id }: { id: string }) {
  const { search } = useNavigation();
  const state = useGroupState(id, search["message"] ?? search["messageId"]);
  const load = surfaceLoad(state);
  const { connected } = useSurfaceLive("group", id && load !== "missing" ? id : null);
  const composer = useRef<SurfaceComposerHandle>(null);
  // Before the messages load, the sidebar can already know the Group.
  const known = useGroups().data?.find((g) => g.id === id);
  const deliver = useDeliver(id);
  if (!id || load === "missing") return <NotFoundScreen />;
  const group = state.data?.group ?? known;
  const retry = () => state.refetch();
  const authorOf = (quote: SurfaceQuote) => quoteAuthor(quote, memberIndex(group?.members ?? [], group?.formerMembers));
  return (
    <AppPage
      active="chats"
      topBar={group ? <GroupTopBar group={group} /> : undefined}
      composer={
        !group ? undefined : group.archived ? (
          <ArchivedComposer draftKey={draftKeyOf(id)} label="This group is archived." />
        ) : (
          <SurfaceComposer
            place={placeOf(id)}
            draftKey={draftKeyOf(id)}
            confirmed={state.data?.messages.map((m) => m.idempotencyKey)}
            placeholder={`Message ${group.name}`}
            voiceBots={leadFirst(group)}
            deliver={deliver}
            authorOf={authorOf}
            handleRef={composer}
          />
        )
      }
    >
      {state.data ? (
        <GroupThread
          id={id}
          state={state.data}
          history={state.history}
          connected={connected}
          composer={composer}
          notice={
            load === "failed" ? (
              <SurfaceRefreshError onRetry={retry} className="mx-auto w-full max-w-chat-column px-4 pt-3" />
            ) : null
          }
        />
      ) : load === "failed" ? (
        <SurfaceLoadError subject="Group" onRetry={retry} />
      ) : (
        <Box className="flex flex-1 items-center justify-center">
          <Spinner />
        </Box>
      )}
    </AppPage>
  );
}

function GroupTopBar({ group }: { group: GroupView }) {
  const { id } = group;
  const nav = useNavigation();
  const rename = useUpdateGroup(id);
  const archive = useUpdateGroup(id);
  const [whoReplies, setWhoReplies] = useState(false);
  const remove = useDeleteGroup();
  return (
    <TopBar
      identity={{
        name: group.name,
        characters: pairOf(group.members),
        detail: `${group.members.length} ${group.members.length === 1 ? "Bot" : "Bots"}`,
      }}
      onBack={() => nav.navigate("/chat")}
      actions={
        <>
          <SurfaceMenu
            kind="Group"
            name={group.name}
            archived={group.archived}
            rename={rename}
            onRename={(name, done) => rename.mutate({ name }, { onSuccess: done })}
            onWhoReplies={() => setWhoReplies(true)}
            remove={remove}
            onDelete={() => remove.mutate(id, { onSuccess: () => nav.navigate("/chat", { replace: true }) })}
            onArchive={(archived) => archive.mutate({ archived }, { onError: showError })}
          />
          {whoReplies ? <WhoRepliesDialog group={group} onClose={() => setWhoReplies(false)} /> : null}
        </>
      }
    />
  );
}

function GroupThread({
  history,
  id,
  state,
  connected,
  composer,
  notice,
}: {
  id: string;
  state: GroupState;
  history: ReturnType<typeof useGroupState>["history"];
  connected: boolean;
  composer: RefObject<SurfaceComposerHandle | null>;
  notice: ReactNode;
}) {
  const { group } = state;
  useDocumentTitle(group.name);
  useSeenMessages(
    "group",
    id,
    history.messages.map((m) => m.createdAt),
  );
  const time = useSurfaceTime();
  const rounds = useGroupRoundActions(id);
  const { sendOnce } = useOutbox(draftKeyOf(id));
  const deliver = useDeliver(id);
  const members = useMemo(() => memberIndex(group.members, group.formerMembers), [group.members, group.formerMembers]);
  const nameOf = useCallback((botId: string) => members.byId.get(botId)?.name ?? "A Bot", [members]);
  const reactionsOf = useSurfaceReactions({ kind: "group", id }, connected, nameOf);
  const readAloud = useReadAloud(
    draftKeyOf(id),
    placeOf(id),
    group.members.map((m) => m.slug),
    history.messages.map((m) => m.id),
  );
  const list = useRef<MessageListHandle>(null);
  const handoffs = useHandoffRows(group.members, state.working)(`group:${id}`);
  const next = (state.next ?? []).flatMap((botId) => members.byId.get(botId)?.name ?? []);
  const lead = group.members.find((m) => m.id === group.leadBotId);
  const memberLine = [
    "You",
    ...group.members.map((m) => (m.id === group.leadBotId ? `${m.name} (lead)` : m.name)),
  ].join(", ");
  // The active card already shows the latest limit notice. Keep notices from earlier rounds.
  const showLimit = !history.detached && state.roundLimitReached && !group.archived;
  const activeNotice = showLimit
    ? [...state.messages]
        .reverse()
        .find((m) => m.kind === "notice" && m.cards.some((card) => card.type === "round-limit"))
    : undefined;
  const visibleMessages = history.messages.filter((m) => m !== activeNotice && !isEmptyBotMessage(m, m.cards.length));
  const userSent = visibleMessages.some((m) => m.author.kind === "user");
  const lastIntro = [...visibleMessages].reverse().find((m) => m.kind === "intro");
  const busy = !history.detached && state.working.length + handoffs.length > 0;

  const send = (text: string) => {
    if (!group.archived) sendOnce(text, deliver);
  };

  const surface = {
    archived: group.archived,
    reactionsOf,
    readAloud,
    onReply: (quote: SurfaceQuote) => composer.current?.reply(quote),
    linkTo: (messageId: string) =>
      visibleMessages.some((m) => m.id === messageId)
        ? () => list.current?.scrollToItem(messageId)
        : history.hasOlder || history.detached
          ? () => history.open(messageId)
          : undefined,
  };
  const renderMessage = (m: GroupMessage) => {
    const problem = m.problem ? <SurfaceProblemCard author={m.author} problem={m.problem} members={members} /> : null;
    if (m.author.kind === "system" || m.kind === "notice")
      return (
        <>
          <Text className="text-center text-xs text-muted-foreground">{m.text}</Text>
          {problem}
        </>
      );
    return (
      <>
        <SurfaceMessage place={placeOf(id)} message={m} members={members} timeZone={time.timeZone} surface={surface} />
        <SurfaceCards cards={m.cards} members={members} />
        {problem}
        {!group.archived && !userSent && m.id === lastIntro?.id && m.chips.length > 0 ? (
          <SuggestionChips suggestions={m.chips} onPick={send} />
        ) : null}
      </>
    );
  };

  const items: MessageListItem[] = visibleMessages.map((m) => ({
    id: m.id,
    node: <ChatTurn>{renderMessage(m)}</ChatTurn>,
  }));
  const groupBar = (
    <GroupBar
      characters={group.members.map((m) => m.character)}
      members={memberLine}
      {...(state.round.count > 0 ? { round: `Round ${state.round.count} of ${state.round.limit}` } : {})}
    />
  );

  if (showLimit)
    items.push({
      id: "round-limit",
      node: (
        <RoundLimit
          pending={
            rounds.continueRounds.isPending ? "continue" : rounds.requestSummary.isPending ? "summary" : undefined
          }
          onContinue={() =>
            rounds.continueRounds.isPending ? undefined : rounds.continueRounds.mutate(3, { onError: showError })
          }
          onSummary={() =>
            rounds.requestSummary.isPending
              ? undefined
              : rounds.requestSummary.mutate(undefined, { onError: showError })
          }
        />
      ),
    });
  if (busy)
    items.push({
      id: "working",
      node: (
        <ChatTurn>
          <WorkingLines working={state.working} members={members} />
          {next.length > 0 ? <Text className="text-sm text-muted-foreground">{`Next: ${next.join(", ")}`}</Text> : null}
          {handoffs}
        </ChatTurn>
      ),
    });

  return (
    <Box className="flex min-h-0 flex-1 flex-col">
      {notice}
      <MessageSelection actions={SELECTION_ACTIONS}>
        <SurfaceHistoryList
          history={history}
          header={[{ id: "group-members", node: groupBar }]}
          compact
          items={items}
          label={lead ? `${group.name}, led by ${lead.name}` : group.name}
          list={list}
        />
      </MessageSelection>
    </Box>
  );
}
