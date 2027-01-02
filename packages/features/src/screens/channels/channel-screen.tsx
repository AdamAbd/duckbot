import { SurfaceHistoryList } from "../bots/surface-history";
import {
  useChannelState,
  useChannels,
  useContinueThread,
  useDeleteChannel,
  usePostReply,
  usePostThread,
  useSurfaceLive,
  useThread,
  useUpdateChannel,
} from "@duckbot/data";
import {
  splitChatFiles,
  THREAD_SUMMARY_REQUEST,
  type ChannelPost,
  type ChannelState,
  type ChannelView,
  type SurfaceQuote,
  type ThreadSummary,
} from "@duckbot/domain";
import {
  Badge,
  Box,
  ChatTurn,
  type MessageListHandle,
  MessageSelection,
  PLATFORM,
  RepliesDivider,
  ReplySummary,
  RoundLimit,
  Spinner,
  Text,
  ThreadPanel,
  TopBar,
  type DuckCharacter,
  type MessageListItem,
} from "@duckbot/ui";
import { useCallback, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { AppPage } from "../../app/app-page";
import { NotFoundScreen, useDocumentTitle, useRouteParams } from "../../app/route-frame";
import { useNavigation, useSearchUpdater } from "../../navigation";
import { useUserText } from "../../app/config";
import { copySelection } from "../chat/message-actions";
import { useReadAloud } from "../chat/use-read-aloud";
import { useOutbox, type Deliver } from "../chat/outbox";
import { saveQuoteDraft } from "../chat/quote-draft";
import { useSurfaceReactions } from "../chat/reaction-outbox";
import { splitLabels } from "./labels";
import { botCharacter, useSeenMessages } from "../bots/contacts";
import { useHandoffRows } from "../bots/handoff";
import { ArchivedComposer, SurfaceComposer, type SurfaceComposerHandle } from "../bots/surface-composer";
import { SurfaceLoadError, SurfaceRefreshError, surfaceLoad } from "../bots/surface-load";
import { SurfaceMenu } from "../bots/surface-menu";
import { showError } from "../settings/parts";
import {
  SurfaceCards,
  SurfaceMessage,
  SurfaceProblemCard,
  isEmptyBotMessage,
  WorkingLines,
  memberIndex,
  quoteAuthor,
  useSurfaceTime,
  type MemberIndex,
  type SurfaceActions,
} from "../bots/surface-parts";

/**
 * `/channels/$channel` (I4, I11): an asynchronous topic area, one `ChannelDO` per Channel. The
 * Channel shows only opening messages with a Reply Summary. `?thread=<id>` opens the 400 px Thread
 * Panel (I5; full screen on mobile) with a Reply composer only.
 *
 * A message that starts with `key=value` tokens on its first line sets the Thread labels
 * (Design Backlog: labels have no editor). For example `status=open owner=research-bot`.
 */

const placeOf = (slug: string) => `channel:${slug}`;
const threadDraftKey = (slug: string, thread: string) => `thread.${slug}.${thread}`;
const SELECTION_ACTIONS = [copySelection];

export function ChannelScreen() {
  const { channel = "" } = useRouteParams();
  return <ChannelPage key={channel} slug={channel} />;
}

/** One page for all load states, so a Retry that works does not reset the Composer. */
function ChannelPage({ slug }: { slug: string }) {
  const nav = useNavigation();
  const state = useChannelState(slug, nav.search.thread ?? nav.search["message"] ?? nav.search["messageId"]);
  const load = surfaceLoad(state);
  const { connected } = useSurfaceLive("channel", slug && load !== "missing" ? slug : null);
  // Before the Threads load, the sidebar can already know the Channel.
  const known = useChannels().data?.find((c) => c.slug === slug);
  const setSearch = useSearchUpdater();
  const { mutateAsync: postThread } = usePostThread(slug);
  // The Channel view shows the replies of a Thread as `Last reply`. That counts as read.
  useSeenMessages(
    "channel",
    state.data?.channel.id,
    state.history.messages.flatMap((t) => [t.opening.createdAt, t.replies.lastReplyAt]),
  );
  const channel = state.data?.channel ?? known;
  const members = useMemo(
    () => memberIndex(channel?.members ?? [], channel?.formerMembers),
    [channel?.members, channel?.formerMembers],
  );
  const nameOf = useCallback((botId: string) => members.byId.get(botId)?.name ?? "A Bot", [members]);
  const reactionsOf = useSurfaceReactions({ kind: "channel", slug }, connected, nameOf);
  const userText = useUserText();
  const threadComposer = useRef<SurfaceComposerHandle>(null);
  if (!slug || load === "missing") return <NotFoundScreen />;
  const openThread = nav.search.thread ?? null;
  /** A Channel has no replies of its own: `Reply` on an opening message goes to its Thread. */
  const replyInThread = (thread: string, quote: SurfaceQuote) => {
    if (thread === openThread && threadComposer.current) return threadComposer.current.reply(quote);
    saveQuoteDraft(userText, threadDraftKey(slug, thread), quote);
    setSearch({ thread });
  };
  const retry = () => state.refetch();
  const deliver: Deliver = (message, idempotencyKey) => {
    const { text, files } = splitChatFiles(message);
    const { labels, markdown, removed } = splitLabels(text);
    // A message with only labels has no text to post: send it as the User wrote it.
    if (!markdown && files.length === 0) return postThread({ markdown: text, idempotencyKey });
    // The File Names moved with the text.
    const attachments = files.map(({ at = [], ...file }) => {
      const moved = at.map((from) => from - removed).filter((from) => from >= 0);
      return moved.length > 0 ? { ...file, at: moved } : file;
    });
    return postThread({
      markdown,
      idempotencyKey,
      ...(attachments.length > 0 ? { attachments } : {}),
      ...(Object.keys(labels).length > 0 ? { labels } : {}),
    });
  };
  return (
    <AppPage
      active="chats"
      topBar={channel ? <ChannelTopBar channel={channel} /> : undefined}
      composer={
        !channel ? undefined : channel.archived ? (
          <ArchivedComposer draftKey={`channel.${slug}`} label="This channel is archived." />
        ) : (
          <SurfaceComposer
            place={placeOf(slug)}
            draftKey={`channel.${slug}`}
            confirmed={state.data?.threads.map((t) => t.opening.idempotencyKey)}
            placeholder={`Message #${channel.name}`}
            voiceBots={channel.members.map((m) => m.slug)}
            deliver={deliver}
          />
        )
      }
      rightPanel={
        openThread && state.data ? (
          <ThreadPanelHost
            key={openThread}
            slug={slug}
            channel={state.data.channel}
            thread={openThread}
            composer={threadComposer}
            reactionsOf={reactionsOf}
            onClose={() => setSearch({ thread: undefined, message: undefined, messageId: undefined })}
          />
        ) : undefined
      }
    >
      {state.data ? (
        <ChannelThreads
          state={state.data}
          history={state.history}
          reactionsOf={reactionsOf}
          onReply={replyInThread}
          notice={
            load === "failed" ? (
              <SurfaceRefreshError onRetry={retry} className="mx-auto w-full max-w-chat-column px-4 pt-3" />
            ) : null
          }
        />
      ) : load === "failed" ? (
        <SurfaceLoadError subject="Channel" onRetry={retry} />
      ) : (
        <Box className="flex flex-1 items-center justify-center">
          <Spinner />
        </Box>
      )}
    </AppPage>
  );
}

function ChannelTopBar({ channel }: { channel: ChannelView }) {
  const nav = useNavigation();
  return (
    <TopBar
      identity={{ name: channel.name, detail: "Channel" }}
      onBack={() => nav.navigate("/chat")}
      actions={<ChannelMenu channel={channel} />}
    />
  );
}

function ChannelMenu({ channel }: { channel: ChannelView }) {
  const { slug } = channel;
  const nav = useNavigation();
  const rename = useUpdateChannel(slug);
  const archive = useUpdateChannel(slug);
  const remove = useDeleteChannel();
  return (
    <SurfaceMenu
      kind="Channel"
      name={channel.name}
      archived={channel.archived}
      rename={rename}
      onRename={(name, done) => rename.mutate({ name }, { onSuccess: done })}
      remove={remove}
      onDelete={() => remove.mutate(slug, { onSuccess: () => nav.navigate("/chat", { replace: true }) })}
      onArchive={(archived) => archive.mutate({ archived }, { onError: showError })}
    />
  );
}

function repliers(summary: ThreadSummary, members: MemberIndex): DuckCharacter[] {
  return summary.replies.replierIds
    .filter((id) => id !== "user")
    .slice(0, 3)
    .map((id) => botCharacter(members.byId.get(id)));
}

function Labels({ labels }: { labels: Record<string, string> }) {
  const entries = Object.entries(labels);
  if (entries.length === 0) return null;
  return (
    <Box className="flex flex-row flex-wrap gap-1">
      {entries.map(([k, v]) => (
        <Badge key={k} variant="secondary">{`${k}=${v}`}</Badge>
      ))}
    </Box>
  );
}

const isHiddenChannelPost = (post: ChannelPost) =>
  isEmptyBotMessage({ ...post, text: post.markdown }, post.cards.length);

function Post({
  slug,
  post,
  members,
  timeZone,
  surface,
}: {
  slug: string;
  post: ChannelPost;
  members: MemberIndex;
  timeZone: string;
  surface: SurfaceActions;
}) {
  return (
    <>
      {post.author.kind === "system" ? (
        <Text className="text-xs text-muted-foreground">{post.markdown}</Text>
      ) : (
        <SurfaceMessage
          place={placeOf(slug)}
          message={{ ...post, text: post.markdown }}
          members={members}
          timeZone={timeZone}
          surface={surface}
        />
      )}
      <SurfaceCards cards={post.cards} members={members} />
      {post.problem ? <SurfaceProblemCard author={post.author} problem={post.problem} members={members} /> : null}
    </>
  );
}

function ChannelThreads({
  history,
  state,
  reactionsOf,
  onReply,
  notice,
}: {
  state: ChannelState;
  history: ReturnType<typeof useChannelState>["history"];
  reactionsOf: SurfaceActions["reactionsOf"];
  onReply: (thread: string, quote: SurfaceQuote) => void;
  notice: ReactNode;
}) {
  const { channel } = state;
  useDocumentTitle(`#${channel.name}`);
  const setSearch = useSearchUpdater();
  const time = useSurfaceTime();
  const members = useMemo(
    () => memberIndex(channel.members, channel.formerMembers),
    [channel.members, channel.formerMembers],
  );
  const handoffs = useHandoffRows(channel.members, state.working);
  const readAloud = useReadAloud(
    `channel.${channel.slug}`,
    placeOf(channel.slug),
    channel.members.map((m) => m.slug),
  );

  const list = useRef<MessageListHandle>(null);
  const visibleThreads = history.messages.filter((t) => !isHiddenChannelPost(t.opening));
  const items: MessageListItem[] = visibleThreads.map((t) => {
    const working = state.working.filter((w) => w.threadId === t.id);
    const surface: SurfaceActions = {
      archived: channel.archived,
      reactionsOf,
      readAloud,
      onReply: (quote) => onReply(t.id, quote),
    };
    return {
      id: t.id,
      node: (
        <ChatTurn>
          <Post slug={channel.slug} post={t.opening} members={members} timeZone={time.timeZone} surface={surface} />
          <Labels labels={t.labels} />
          {t.replies.replyCount > 0 ? (
            <ReplySummary
              botOpening={t.opening.author.kind === "bot"}
              characters={repliers(t, members)}
              replies={`${t.replies.replyCount} ${t.replies.replyCount === 1 ? "reply" : "replies"}`}
              lastReply={t.replies.lastReplyAt ? `Last reply ${time.hm(t.replies.lastReplyAt)}` : ""}
              onOpen={() => setSearch({ thread: t.id })}
            />
          ) : null}
          {t.failures?.map((failure) => (
            <Post
              key={failure.id}
              slug={channel.slug}
              post={failure}
              members={members}
              timeZone={time.timeZone}
              surface={surface}
            />
          ))}
          <WorkingLines working={working} members={members} />
          {handoffs(`channel:${channel.id}:${t.id}`)}
        </ChatTurn>
      ),
    };
  });

  return (
    <Box className="flex min-h-0 flex-1 flex-col">
      {notice}
      {channel.description ? (
        <Text className="mx-auto w-full max-w-chat-column px-4 pt-4 text-sm text-muted-foreground">
          {channel.description}
        </Text>
      ) : null}
      <MessageSelection actions={SELECTION_ACTIONS}>
        <SurfaceHistoryList
          list={list}
          history={history}
          target={visibleThreads.find((t) => t.opening.id === history.target)?.id ?? history.target}
          items={items}
          label={`#${channel.name}`}
        />
      </MessageSelection>
    </Box>
  );
}

/** The panel shows the opening message that the Channel view also shows. */
const postElementId = (id: string) => `thread-${id}`;

function ThreadPanelHost({
  slug,
  channel,
  thread,
  composer,
  reactionsOf,
  onClose,
}: {
  slug: string;
  channel: ChannelView;
  thread: string;
  composer: RefObject<SurfaceComposerHandle | null>;
  reactionsOf: SurfaceActions["reactionsOf"];
  onClose: () => void;
}) {
  const { search } = useNavigation();
  const list = useRef<MessageListHandle>(null);
  const detail = useThread(slug, thread, search["message"] ?? search["messageId"]);
  const { history } = detail;
  const load = surfaceLoad(detail);
  const { mutateAsync: postReply } = usePostReply(slug, thread);
  const more = useContinueThread(slug, thread);
  const draftKey = threadDraftKey(slug, thread);
  const { items: outbox, sendOnce } = useOutbox(draftKey);
  const summarySending = outbox.some((i) => i.status === "sending" && i.text === THREAD_SUMMARY_REQUEST);
  const members = useMemo(
    () => memberIndex(channel.members, channel.formerMembers),
    [channel.members, channel.formerMembers],
  );
  const time = useSurfaceTime();
  const handoffs = useHandoffRows(channel.members, detail.data?.working ?? [])(`channel:${channel.id}:${thread}`);
  const readAloud = useReadAloud(
    draftKey,
    placeOf(slug),
    channel.members.map((m) => m.slug),
  );
  const d = load === "missing" ? undefined : detail.data;
  const retry = () => detail.refetch();
  const deliver: Deliver = (message, idempotencyKey, quote) => {
    const { text: markdown, files } = splitChatFiles(message);
    return postReply({ markdown, idempotencyKey, quote, ...(files.length > 0 ? { attachments: files } : {}) });
  };
  const visibleReplies = history.messages.filter((r) => !isHiddenChannelPost(r));
  const count = d?.thread.replies.replyCount ?? 0;
  const surface: SurfaceActions = {
    archived: channel.archived,
    reactionsOf,
    readAloud,
    onReply: (quote) => composer.current?.reply(quote),
    linkTo: (messageId) => {
      if (d?.thread.opening.id === messageId || visibleReplies.some((r) => r.id === messageId))
        return () =>
          (PLATFORM as string) === "web"
            ? document.getElementById(postElementId(messageId))?.scrollIntoView({ block: "center", behavior: "smooth" })
            : list.current?.scrollToItem(messageId);
      return history.hasOlder || history.detached ? () => history.open(messageId) : undefined;
    },
  };
  return (
    <ThreadPanel
      paged={!!d}
      channel={`#${channel.name}`}
      onClose={onClose}
      actions={<ChannelMenu channel={channel} />}
      composer={
        !d ? undefined : channel.archived ? (
          <ArchivedComposer draftKey={draftKey} />
        ) : (
          <SurfaceComposer
            place={placeOf(slug)}
            draftKey={draftKey}
            confirmed={d.replies.map((r) => r.idempotencyKey)}
            placeholder="Reply"
            voiceBots={channel.members.map((m) => m.slug)}
            deliver={deliver}
            authorOf={(quote) => quoteAuthor(quote, members)}
            handleRef={composer}
          />
        )
      }
    >
      {!d ? (
        load === "missing" ? (
          <Text className="text-sm text-muted-foreground">This thread is gone.</Text>
        ) : load === "failed" ? (
          <SurfaceLoadError subject="Thread" onRetry={retry} />
        ) : (
          <Spinner />
        )
      ) : (
        <MessageSelection actions={SELECTION_ACTIONS}>
          {load === "failed" ? <SurfaceRefreshError onRetry={retry} /> : null}
          <SurfaceHistoryList
            compact
            label="Thread replies"
            history={history}
            list={list}
            startAt={(PLATFORM as string) === "web" && !history.hasOlder && !history.paged ? "start" : "end"}
            header={[
              {
                id: d.thread.opening.id,
                node: (
                  <Box className="flex flex-col gap-4">
                    <Box id={postElementId(d.thread.opening.id)}>
                      <ChatTurn>
                        <Post
                          slug={slug}
                          post={d.thread.opening}
                          members={members}
                          timeZone={time.timeZone}
                          surface={surface}
                        />
                        <Labels labels={d.thread.labels} />
                      </ChatTurn>
                    </Box>

                    {count > 0 ? <RepliesDivider label={`${count} ${count === 1 ? "reply" : "replies"}`} /> : null}
                  </Box>
                ),
              },
            ]}
            items={[
              ...visibleReplies.map((r) => ({
                id: r.id,
                node: (
                  <Box key={r.id} id={postElementId(r.id)}>
                    <ChatTurn>
                      <Post slug={slug} post={r} members={members} timeZone={time.timeZone} surface={surface} />
                    </ChatTurn>
                  </Box>
                ),
              })),
              ...(!history.detached && (d.roundLimitReached || d.working.length + handoffs.length > 0)
                ? [
                    {
                      id: "thread-status",
                      node: (
                        <Box className="flex flex-col gap-4">
                          {d.roundLimitReached && !channel.archived ? (
                            <RoundLimit
                              pending={more.isPending ? "continue" : summarySending ? "summary" : undefined}
                              onContinue={() => (more.isPending ? undefined : more.mutate(3, { onError: showError }))}
                              onSummary={() => sendOnce(THREAD_SUMMARY_REQUEST, deliver)}
                            />
                          ) : null}
                          {d.working.length + handoffs.length > 0 ? (
                            <ChatTurn>
                              <WorkingLines working={d.working} members={members} />
                              {handoffs}
                            </ChatTurn>
                          ) : null}
                        </Box>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </MessageSelection>
      )}
    </ThreadPanel>
  );
}
