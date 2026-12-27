import {
  useDeleteGroup,
  useGroupRoundActions,
  useGroupState,
  useGroups,
  usePostGroupMessage,
  useSurfaceLive,
  useUpdateGroup,
} from "@duckbot/data";
import type { GroupMessage, GroupState, GroupView, ResponderMode } from "@duckbot/domain";
import {
  Box,
  ChatMessage,
  ChatTurn,
  FilterSelect,
  GroupBar,
  MessageList,
  RoundLimit,
  Spinner,
  SuggestionChips,
  Text,
  TopBar,
  type MessageListItem,
} from "@duckbot/ui";
import { useMemo, type ReactNode } from "react";
import { AppPage } from "../../app/app-page";
import { NotFoundScreen, useDocumentTitle, useRouteParams } from "../../app/route-frame";
import { useNavigation } from "../../navigation";
import { useOutbox, type Deliver } from "../chat/outbox";
import { isNothingToReportMessage } from "../chat/thread-model";
import { pairOf, useSeenMessages } from "../bots/contacts";
import { ArchivedComposer, SurfaceComposer } from "../bots/surface-composer";
import { SurfaceLoadError, SurfaceRefreshError, surfaceLoad } from "../bots/surface-load";
import { SurfaceMenu } from "../bots/surface-menu";
import { showError } from "../settings/parts";
import { SurfaceCards, WorkingLines, authorHeader, memberIndex, useSurfaceTime } from "../bots/surface-parts";

/**
 * `/groups/$group` (I3, I10): a synchronous conversation between the User and several Bots, one
 * `GroupDO` per Group. Responder Mode is a small filter in the Top Bar (Design Backlog: the mode
 * selector has no dedicated screen). The Round Limit card stops Bot-to-Bot loops.
 */

const MODES: ReadonlyArray<{ value: ResponderMode; label: string }> = [
  { value: "lead", label: "Lead" },
  { value: "auto", label: "Auto" },
  { value: "all", label: "All" },
  { value: "mention", label: "Mention" },
];

const draftKeyOf = (id: string) => `group.${id}`;

export function GroupScreen() {
  const { group = "" } = useRouteParams();
  return <GroupPage key={group} id={group} />;
}

function useDeliver(id: string): Deliver {
  const { mutateAsync } = usePostGroupMessage(id);
  return (text, idempotencyKey) => mutateAsync({ text, idempotencyKey });
}

/** One page for all load states, so a Retry that works does not reset the Composer. */
function GroupPage({ id }: { id: string }) {
  const state = useGroupState(id);
  const load = surfaceLoad(state);
  useSurfaceLive("group", id && load !== "missing" ? id : null);
  // Before the messages load, the sidebar can already know the Group.
  const known = useGroups().data?.find((g) => g.id === id);
  const deliver = useDeliver(id);
  if (!id || load === "missing") return <NotFoundScreen />;
  const group = state.data?.group ?? known;
  const retry = () => state.refetch();
  return (
    <AppPage
      active="chats"
      topBar={group ? <GroupTopBar group={group} /> : undefined}
      composer={
        !group ? undefined : group.archived ? (
          <ArchivedComposer draftKey={draftKeyOf(id)} label="This group is archived." />
        ) : (
          <SurfaceComposer draftKey={draftKeyOf(id)} placeholder={`Message ${group.name}`} deliver={deliver} />
        )
      }
    >
      {state.data ? (
        <GroupThread
          id={id}
          state={state.data}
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
  const update = useUpdateGroup(id);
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
        <Box className="flex flex-row items-center gap-1">
          <FilterSelect
            label="Who replies"
            options={MODES.map((m) => ({ ...m }))}
            value={group.responderMode}
            onValueChange={(v) => update.mutate({ responderMode: v as ResponderMode })}
          />
          <SurfaceMenu
            kind="Group"
            name={group.name}
            archived={group.archived}
            onRename={(name, done) => update.mutate({ name }, { onSuccess: done })}
            renameError={update.variables?.name ? update.error : null}
            onArchive={(archived) => update.mutate({ archived })}
            onDelete={() => remove.mutate(id, { onSuccess: () => nav.navigate("/desk", { replace: true }) })}
            savingName={update.isPending && update.variables.name !== undefined}
            removing={remove.isPending}
            error={remove.error}
          />
        </Box>
      }
    />
  );
}

function GroupThread({ id, state, notice }: { id: string; state: GroupState; notice: ReactNode }) {
  const { group } = state;
  useDocumentTitle(group.name);
  useSeenMessages(
    "group",
    id,
    state.messages.map((m) => m.createdAt),
  );
  const time = useSurfaceTime();
  const rounds = useGroupRoundActions(id);
  const { sendOnce } = useOutbox(draftKeyOf(id));
  const deliver = useDeliver(id);
  const members = useMemo(() => memberIndex(group.members), [group.members]);
  const lead = group.members.find((m) => m.id === group.leadBotId);
  const memberLine = [
    "You",
    ...group.members.map((m) => (m.id === group.leadBotId ? `${m.name} (lead)` : m.name)),
  ].join(", ");
  const visibleMessages = state.messages.filter(
    (m) => !(m.author.kind === "bot" && m.cards.length === 0 && isNothingToReportMessage(m.text)),
  );
  const userSent = visibleMessages.some((m) => m.author.kind === "user");
  const lastIntro = [...visibleMessages].reverse().find((m) => m.kind === "intro");
  const busy = state.working.length > 0;

  const send = (text: string) => {
    if (!group.archived) sendOnce(text, deliver);
  };

  const renderMessage = (m: GroupMessage) => {
    if (m.author.kind === "user") return <ChatMessage sender="user" text={m.text} />;
    if (m.author.kind === "system" || m.kind === "notice")
      return <Text className="text-center text-xs text-muted-foreground">{m.text}</Text>;
    const header = authorHeader(m.author, members, m.createdAt, time.timeZone);
    return (
      <>
        <ChatMessage sender="bot" text={m.text} {...(header ? { header } : {})} />
        <SurfaceCards cards={m.cards} members={members} />
        {!userSent && m.id === lastIntro?.id && m.chips.length > 0 ? (
          <SuggestionChips suggestions={m.chips} onPick={send} />
        ) : null}
      </>
    );
  };

  const items: MessageListItem[] = visibleMessages.map((m) => ({
    id: m.id,
    node: <ChatTurn>{renderMessage(m)}</ChatTurn>,
  }));
  if (state.roundLimitReached)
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
        </ChatTurn>
      ),
    });

  return (
    <Box className="flex min-h-0 flex-1 flex-col">
      {notice}
      <Box className="mx-auto w-full max-w-chat-column px-4 pt-3">
        <GroupBar
          characters={group.members.map((m) => m.character)}
          members={memberLine}
          round={`Round ${state.round.count} of ${state.round.limit}`}
        />
      </Box>
      <MessageList items={items} label={lead ? `${group.name}, led by ${lead.name}` : group.name} />
    </Box>
  );
}
