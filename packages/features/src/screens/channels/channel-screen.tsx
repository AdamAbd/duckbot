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
import type { ChannelPost, ChannelState, ChannelView, ThreadSummary } from "@duckbot/domain";
import {
  Badge,
  Box,
  ChatMessage,
  ChatTurn,
  AttachmentTile,
  MessageList,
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
import { useMemo, type ReactNode } from "react";
import { AppPage } from "../../app/app-page";
import { NotFoundScreen, useDocumentTitle, useRouteParams } from "../../app/route-frame";
import { useNavigation, useSearchUpdater } from "../../navigation";
import { useOutbox, type Deliver } from "../chat/outbox";
import { isNothingToReportMessage } from "../chat/thread-model";
import { splitLabels } from "./labels";
import { botCharacter, useSeenMessages } from "../bots/contacts";
import { ArchivedComposer, SurfaceComposer } from "../bots/surface-composer";
import { SurfaceLoadError, SurfaceRefreshError, surfaceLoad } from "../bots/surface-load";
import { SurfaceMenu } from "../bots/surface-menu";
import { showError } from "../settings/parts";
import {
  SurfaceCards,
  WorkingLines,
  authorHeader,
  memberIndex,
  useSurfaceTime,
  type MemberIndex,
} from "../bots/surface-parts";

/**
 * `/channels/$channel` (I4, I11): an asynchronous topic area, one `ChannelDO` per Channel. The
 * Channel shows only opening messages with a Reply Summary. `?thread=<id>` opens the 400 px Thread
 * Panel (I5; full screen on mobile) with a Reply composer only.
 *
 * A message that starts with `key=value` tokens on its first line sets the Thread labels
 * (Design Backlog: labels have no editor). For example `status=open owner=research-bot`.
 */

/** `Request summary` in a Thread: a User reply (it resets the round count and wakes the Bots). */
const SUMMARY_REQUEST = "Summarize this thread in a few lines.";

export function ChannelScreen() {
  const { channel = "" } = useRouteParams();
  return <ChannelPage key={channel} slug={channel} />;
}

/** One page for all load states, so a Retry that works does not reset the Composer. */
function ChannelPage({ slug }: { slug: string }) {
  const state = useChannelState(slug);
  const load = surfaceLoad(state);
  useSurfaceLive("channel", slug && load !== "missing" ? slug : null);
  // Before the Threads load, the sidebar can already know the Channel.
  const known = useChannels().data?.find((c) => c.slug === slug);
  const nav = useNavigation();
  const setSearch = useSearchUpdater();
  const { mutateAsync: postThread } = usePostThread(slug);
  // The Channel view shows the replies of a Thread as `Last reply`. That counts as read.
  useSeenMessages(
    "channel",
    state.data?.channel.id,
    state.data?.threads.flatMap((t) => [t.opening.createdAt, t.replies.lastReplyAt]),
  );
  if (!slug || load === "missing") return <NotFoundScreen />;
  const channel = state.data?.channel ?? known;
  const openThread = nav.search.thread ?? null;
  const retry = () => state.refetch();
  const deliver: Deliver = (text, idempotencyKey) => {
    const { labels, markdown } = splitLabels(text);
    // A message with only labels has no text to post: send it as the User wrote it.
    if (!markdown) return postThread({ markdown: text, idempotencyKey });
    return postThread({ markdown, idempotencyKey, ...(Object.keys(labels).length > 0 ? { labels } : {}) });
  };
  return (
    <AppPage
      active="chats"
      topBar={channel ? <ChannelTopBar channel={channel} /> : undefined}
      composer={
        !channel ? undefined : channel.archived ? (
          <ArchivedComposer draftKey={`channel.${slug}`} label="This channel is archived." />
        ) : (
          <SurfaceComposer draftKey={`channel.${slug}`} placeholder={`Message #${channel.slug}`} deliver={deliver} />
        )
      }
      rightPanel={
        openThread && state.data ? (
          <ThreadPanelHost
            key={openThread}
            slug={slug}
            channel={state.data.channel}
            thread={openThread}
            onClose={() => setSearch({ thread: undefined })}
          />
        ) : undefined
      }
    >
      {state.data ? (
        <ChannelThreads
          state={state.data}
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
  const { slug } = channel;
  const nav = useNavigation();
  const update = useUpdateChannel(slug);
  const remove = useDeleteChannel();
  return (
    <TopBar
      identity={{ name: channel.slug }}
      onBack={() => nav.navigate("/chat")}
      actions={
        <SurfaceMenu
          kind="Channel"
          name={`#${channel.slug}`}
          archived={channel.archived}
          onRename={(name, done) =>
            update.mutate(
              { name },
              {
                onSuccess: (c) => {
                  done();
                  nav.navigate(`/channels/${c.slug}`, { replace: true });
                },
              },
            )
          }
          renameError={update.variables?.name ? update.error : null}
          onArchive={(archived) => update.mutate({ archived })}
          onDelete={() => remove.mutate(slug, { onSuccess: () => nav.navigate("/desk", { replace: true }) })}
          savingName={update.isPending && update.variables.name !== undefined}
          removing={remove.isPending}
          error={remove.error}
        />
      }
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

function isHiddenChannelPost(post: ChannelPost): boolean {
  return (
    post.author.kind === "bot" &&
    post.cards.length === 0 &&
    post.attachments.length === 0 &&
    isNothingToReportMessage(post.markdown)
  );
}

function Post({ post, members, timeZone }: { post: ChannelPost; members: MemberIndex; timeZone: string }) {
  const header = authorHeader(post.author, members, post.createdAt, timeZone);
  return (
    <>
      {post.author.kind === "user" ? (
        <ChatMessage sender="user" text={post.markdown} />
      ) : post.author.kind === "system" ? (
        <Text className="text-xs text-muted-foreground">{post.markdown}</Text>
      ) : (
        <ChatMessage sender="bot" text={post.markdown} {...(header ? { header } : {})} />
      )}
      {post.attachments.map((a) => (
        <AttachmentTile
          key={a.id}
          className={post.author.kind === "user" ? "self-end" : "self-start"}
          attachment={{ id: a.id, kind: a.mimeType.startsWith("image/") ? "image" : "file", name: a.name }}
        />
      ))}
      <SurfaceCards cards={post.cards} members={members} />
    </>
  );
}

function ChannelThreads({ state, notice }: { state: ChannelState; notice: ReactNode }) {
  const { channel } = state;
  useDocumentTitle(`#${channel.slug}`);
  const setSearch = useSearchUpdater();
  const time = useSurfaceTime();
  const members = useMemo(() => memberIndex(channel.members), [channel.members]);

  const visibleThreads = state.threads.filter((t) => !isHiddenChannelPost(t.opening));
  const items: MessageListItem[] = visibleThreads.map((t) => {
    const working = state.working.filter((w) => w.threadId === t.id);
    return {
      id: t.id,
      node: (
        <ChatTurn>
          <Post post={t.opening} members={members} timeZone={time.timeZone} />
          <Labels labels={t.labels} />
          {t.replies.replyCount > 0 ? (
            <ReplySummary
              characters={repliers(t, members)}
              replies={`${t.replies.replyCount} ${t.replies.replyCount === 1 ? "reply" : "replies"}`}
              lastReply={t.replies.lastReplyAt ? `Last reply ${time.hm(t.replies.lastReplyAt)}` : ""}
              onOpen={() => setSearch({ thread: t.id })}
            />
          ) : null}
          <WorkingLines working={working} members={members} />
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
      <MessageList items={items} label={`#${channel.slug}`} />
    </Box>
  );
}

function ThreadPanelHost({
  slug,
  channel,
  thread,
  onClose,
}: {
  slug: string;
  channel: ChannelView;
  thread: string;
  onClose: () => void;
}) {
  const detail = useThread(slug, thread);
  const load = surfaceLoad(detail);
  const { mutateAsync: postReply } = usePostReply(slug, thread);
  const more = useContinueThread(slug, thread);
  const draftKey = `thread.${slug}.${thread}`;
  const { items: outbox, sendOnce } = useOutbox(draftKey);
  const summarySending = outbox.some((i) => i.status === "sending" && i.text === SUMMARY_REQUEST);
  const members = useMemo(() => memberIndex(channel.members), [channel.members]);
  const time = useSurfaceTime();
  const d = load === "missing" ? undefined : detail.data;
  const retry = () => detail.refetch();
  const deliver: Deliver = (markdown, idempotencyKey) => postReply({ markdown, idempotencyKey });
  const visibleReplies = (d?.replies ?? []).filter((r) => !isHiddenChannelPost(r));
  const count = visibleReplies.length;
  return (
    <ThreadPanel
      channel={`#${channel.slug}`}
      onClose={onClose}
      composer={
        !d ? undefined : channel.archived ? (
          <ArchivedComposer draftKey={draftKey} />
        ) : (
          <SurfaceComposer draftKey={draftKey} placeholder="Reply…" deliver={deliver} />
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
        <Box className="flex flex-col gap-6">
          {load === "failed" ? <SurfaceRefreshError onRetry={retry} /> : null}
          <ChatTurn>
            <Post post={d.thread.opening} members={members} timeZone={time.timeZone} />
            <Labels labels={d.thread.labels} />
          </ChatTurn>
          {count > 0 ? <RepliesDivider label={`${count} ${count === 1 ? "reply" : "replies"}`} /> : null}
          {visibleReplies.map((r) => (
            <ChatTurn key={r.id}>
              <Post post={r} members={members} timeZone={time.timeZone} />
            </ChatTurn>
          ))}
          {d.roundLimitReached ? (
            <RoundLimit
              pending={more.isPending ? "continue" : summarySending ? "summary" : undefined}
              onContinue={() => (more.isPending ? undefined : more.mutate(3, { onError: showError }))}
              onSummary={() => sendOnce(SUMMARY_REQUEST, deliver)}
            />
          ) : null}
          {d.working.length > 0 ? (
            <ChatTurn>
              <WorkingLines working={d.working} members={members} />
            </ChatTurn>
          ) : null}
        </Box>
      )}
    </ThreadPanel>
  );
}
