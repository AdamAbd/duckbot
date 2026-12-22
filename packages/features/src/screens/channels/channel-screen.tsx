import {
  useChannelState,
  useContinueThread,
  useDeleteChannel,
  usePostReply,
  usePostThread,
  useSurfaceLive,
  useThread,
  useUpdateChannel,
} from "@duckbot/data";
import type { ChannelPost, ChannelState, ThreadSummary } from "@duckbot/domain";
import {
  Badge,
  Box,
  ChatMessage,
  ChatTurn,
  Composer,
  ErrorCard,
  MessageAttachment,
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
import { useMemo } from "react";
import { AppPage } from "../../app/app-page";
import { NotFoundScreen, useDocumentTitle, useRouteParams } from "../../app/route-frame";
import { useNavigation, useSearchUpdater } from "../../navigation";
import { composerText } from "../chat/composer-text";
import { isNothingToReportMessage } from "../chat/thread-model";
import { useComposerDraft } from "../chat/use-composer-draft";
import { splitLabels } from "./labels";
import { botCharacter } from "../bots/contacts";
import { SurfaceMenu } from "../bots/surface-menu";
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
  const state = useChannelState(channel);
  useSurfaceLive("channel", channel || null);
  if (state.isLoading)
    return (
      <AppPage active="chats">
        <Box className="flex flex-1 items-center justify-center">
          <Spinner />
        </Box>
      </AppPage>
    );
  if (!state.data)
    return state.error ? (
      <AppPage active="chats">
        <ErrorCard
          title="Couldn't load this channel"
          description="Check your connection."
          onRetry={() => void state.refetch()}
          className="mx-auto mt-6 max-w-chat-column"
        />
      </AppPage>
    ) : (
      <NotFoundScreen />
    );
  return <ChannelView key={channel} slug={channel} state={state.data} />;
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
        <MessageAttachment
          key={a.id}
          align={post.author.kind === "user" ? "end" : "start"}
          attachment={{ id: a.id, kind: a.mimeType.startsWith("image/") ? "image" : "file", name: a.name }}
        />
      ))}
      <SurfaceCards cards={post.cards} members={members} />
    </>
  );
}

function ChannelView({ slug, state }: { slug: string; state: ChannelState }) {
  const { channel } = state;
  useDocumentTitle(`#${channel.slug}`);
  const nav = useNavigation();
  const setSearch = useSearchUpdater();
  const time = useSurfaceTime();
  const postThread = usePostThread(slug);
  const update = useUpdateChannel(slug);
  const remove = useDeleteChannel();
  const draftStore = useComposerDraft(`duckbot.draft.channel.${slug}`);
  const members = useMemo(() => memberIndex(channel.members), [channel.members]);
  const openThread = nav.search.thread ?? null;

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

  const send = (text: string) => {
    if (!text || channel.archived) return;
    const { labels, markdown } = splitLabels(text);
    if (!markdown) return;
    draftStore.clear();
    postThread.mutate({ markdown, ...(Object.keys(labels).length > 0 ? { labels } : {}) });
  };

  return (
    <AppPage
      active="chats"
      topBar={
        <TopBar
          actions={
            <SurfaceMenu
              kind="Channel"
              name={`#${channel.slug}`}
              archived={channel.archived}
              onRename={(name) =>
                update.mutate({ name }, { onSuccess: (c) => nav.navigate(`/channels/${c.slug}`, { replace: true }) })
              }
              onArchive={(archived) => update.mutate({ archived })}
              onDelete={() => remove.mutate(slug, { onSuccess: () => nav.navigate("/desk", { replace: true }) })}
              pending={update.isPending || remove.isPending}
              error={remove.error}
            />
          }
        />
      }
      composer={
        channel.archived ? (
          <Text className="text-center text-sm text-muted-foreground">This channel is archived.</Text>
        ) : (
          <Composer
            placeholder={`Message #${channel.slug}`}
            state="idle"
            defaultValue={draftStore.initialValue || undefined}
            onChange={draftStore.onChange}
            onSubmit={(message) => send(composerText(message.markdown))}
          />
        )
      }
      rightPanel={
        openThread ? (
          <ThreadPanelHost
            key={openThread}
            slug={slug}
            channelName={`#${channel.slug}`}
            thread={openThread}
            members={members}
            archived={channel.archived}
            onClose={() => setSearch({ thread: undefined })}
          />
        ) : undefined
      }
    >
      <Box className="flex min-h-0 flex-1 flex-col">
        {channel.description ? (
          <Text className="mx-auto w-full max-w-chat-column px-4 pt-4 text-sm text-muted-foreground">
            {channel.description}
          </Text>
        ) : null}
        <MessageList items={items} label={`#${channel.slug}`} />
      </Box>
    </AppPage>
  );
}

function ThreadPanelHost({
  slug,
  channelName,
  thread,
  members,
  archived,
  onClose,
}: {
  slug: string;
  channelName: string;
  thread: string;
  members: MemberIndex;
  archived: boolean;
  onClose: () => void;
}) {
  const detail = useThread(slug, thread);
  const reply = usePostReply(slug, thread);
  const more = useContinueThread(slug, thread);
  const draftStore = useComposerDraft(`duckbot.draft.thread.${slug}.${thread}`);
  const time = useSurfaceTime();
  const d = detail.data;
  const visibleReplies = (d?.replies ?? []).filter((r) => !isHiddenChannelPost(r));
  const count = visibleReplies.length;
  return (
    <ThreadPanel
      channel={channelName}
      onClose={onClose}
      composer={
        archived || !d ? undefined : (
          <Composer
            placeholder="Reply…"
            state="idle"
            defaultValue={draftStore.initialValue || undefined}
            onChange={draftStore.onChange}
            onSubmit={(message) => {
              const markdown = composerText(message.markdown);
              if (markdown) {
                draftStore.clear();
                reply.mutate({ markdown });
              }
            }}
          />
        )
      }
    >
      {!d ? (
        detail.isLoading ? (
          <Spinner />
        ) : (
          <Text className="text-sm text-muted-foreground">This thread is gone.</Text>
        )
      ) : (
        <Box className="flex flex-col gap-6">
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
              onContinue={() => (more.isPending ? undefined : more.mutate(3))}
              onSummary={() => (reply.isPending ? undefined : reply.mutate({ markdown: SUMMARY_REQUEST }))}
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
