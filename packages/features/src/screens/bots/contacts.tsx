import {
  useBots,
  useChannels,
  useConversations,
  useGroups,
  useMarkConversationRead,
  usePageVisible,
  usePageIntent,
  useRefreshBots,
} from "@duckbot/data";
import {
  messageTime,
  type Bot,
  type ChannelView,
  type ConversationKind,
  type GroupView,
  type MemberBot,
} from "@duckbot/domain";
import type { BotTint, DuckCharacter, SidebarItem, SidebarLoad } from "@duckbot/ui";
import { useEffect, useRef } from "react";
import { useUserText } from "../../app/config";
import { homePath, useSession } from "../../app/session";
import { useNavigation } from "../../navigation";

export function botCharacter(bot: Pick<Bot, "character"> | Pick<MemberBot, "character"> | undefined): DuckCharacter {
  return bot?.character ?? "chief-of-staff";
}

/**
 * The saved Bot Tint by Bot ID, for Groups and Channels only. It comes from the Bot list and not from the members,
 * so a Bot has the same tint in each conversation. A deleted Bot has none, and its bubbles are grey.
 */
export function useBotTints(): (botId: string) => BotTint | undefined {
  const bots = useBots().data;
  const session = useSession().me?.bots;
  return (botId) => (bots ?? session)?.find((b) => b.id === botId)?.tint;
}

/** Two ducks for a Group row: the first two members (one duck repeats for a one-Bot list). */
export function pairOf(members: readonly Pick<MemberBot, "character">[]): readonly [DuckCharacter, DuckCharacter] {
  const a = botCharacter(members[0]);
  const b = members[1] ? botCharacter(members[1]) : a;
  return [a, b];
}

/** The name that the User sees. The address (`slug`) of a Channel does not change with a Rename. */
export function useChannelName(): (slug: string) => string {
  const channels = useChannels();
  return (slug) => channels.data?.find((c) => c.slug === slug)?.name ?? slug;
}

const isLive = (item: { archived: boolean }) => !item.archived;

/**
 * The rows of the sidebar: the Chief of Staff is pinned, then all other Bots, Groups and Channels are
 * `Recent`, the newest message first (without a message: the creation time). Archived Groups and
 * Channels hide. The status is one line: an open Approval, then `Paused`, then the last message.
 */
export function useSidebarRows() {
  const nav = useNavigation();
  const session = useSession();
  const bots = useBots();
  const groups = useGroups();
  const channels = useChannels();
  const conversations = useConversations();
  const visible = usePageVisible();
  const intent = usePageIntent();
  const refreshBots = useRefreshBots();
  // Only the conversations poll. A Bot that is not in a newer list was deleted on another Surface.
  const isGone =
    conversations.dataUpdatedAt > bots.dataUpdatedAt &&
    Boolean(bots.data?.some((b) => !conversations.data?.some((c) => c.kind === "bot" && c.id === b.id)));
  useEffect(() => {
    if (isGone) refreshBots();
  }, [isGone, refreshBots]);
  const timeZone = session.me?.user.timezone ?? "UTC";
  const now = new Date();
  const row = (kind: ConversationKind, item: { id: string; createdAt: string }, path: string, idle?: string) => {
    const summary = conversations.data?.find((c) => c.kind === kind && c.id === item.id);
    const last = summary?.lastMessage;
    const active = nav.pathname === path;
    const preview = summary?.needsApproval ? "Needs your Approval" : last?.text || idle;
    return {
      at: last?.at ?? item.createdAt,
      active,
      onIntent: () => intent(path),
      onSelect: () => nav.navigate(path),
      ...(preview ? { preview } : {}),
      ...(summary?.needsApproval ? { status: "approval" as const } : {}),
      ...(last ? { time: messageTime(last.at, now, timeZone) } : {}),
      // The User sees the open conversation now. The server gets its read position a moment later.
      unread: active && visible ? 0 : (summary?.unread ?? 0),
    };
  };
  const pinned: SidebarItem[] = [];
  const recent: Array<SidebarItem & { at: string }> = [];
  for (const b of bots.data ?? []) {
    const { at, ...shown } = row("bot", b, `/chat/${b.slug}`, b.lastReplyPreview || b.description);
    const paused = b.status === "paused" && shown.status !== "approval";
    const item = {
      id: b.slug,
      kind: "bot",
      name: b.name,
      characters: [botCharacter(b)],
      ...shown,
      ...(paused ? { preview: "Paused" } : {}),
    } satisfies SidebarItem;
    if (b.role === "chief-of-staff") pinned.push(item);
    else recent.push({ ...item, at });
  }
  for (const g of (groups.data ?? []).filter(isLive))
    recent.push({
      id: g.id,
      kind: "group",
      name: g.name,
      characters: pairOf(g.members),
      ...row("group", g, `/groups/${g.id}`, g.members.map((m) => m.name).join(", ")),
    });
  for (const c of (channels.data ?? []).filter(isLive))
    recent.push({
      id: c.id,
      kind: "channel",
      name: c.name,
      ...row("channel", c, `/channels/${c.slug}`, c.description),
    });
  recent.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const pending: SidebarLoad[] = [];
  for (const [label, query] of [
    ["Bots", bots],
    ["Groups", groups],
    ["Channels", channels],
    ["Recent", conversations],
  ] as const) {
    if (query.data !== undefined) continue;
    if (query.isError || query.fetchStatus === "paused") pending.push({ label, retry: () => void query.refetch() });
    else if (label !== "Recent" || (!pinned.length && !recent.length && !pending.length)) pending.push({ label });
  }
  return { pending, pinned, recent: recent.map(({ at: _, ...item }) => item) };
}

/** The User sees the messages with these times on this screen, so they are read. */
export function useSeenMessages(
  kind: ConversationKind,
  id: string | undefined,
  times: ReadonlyArray<string | null> = [],
): void {
  const covered = useNavigation().focused === false;
  const newest = times.reduce<string | undefined>((max, at) => (at && (!max || at > max) ? at : max), undefined);
  useMarkConversationRead(kind, id, covered ? undefined : newest);
}

const LAST_CONVERSATION = "last-conversation";

const groupPaths = (groups?: readonly GroupView[]) => groups?.filter(isLive).map((g) => `/groups/${g.id}`);
const channelPaths = (channels?: readonly ChannelView[]) => channels?.filter(isLive).map((c) => `/channels/${c.slug}`);

/** The saved address, and the list that tells if a conversation exists. */
function useSavedConversation() {
  const session = useSession();
  const text = useUserText();
  const bots = useBots();
  const groups = useGroups();
  const channels = useChannels();
  const home = homePath(session.me);
  // The session has the Bots, so this list is always there.
  const botPaths = (bots.data ?? session.me?.bots ?? []).map((b) => `/chat/${b.slug}`);
  return {
    text,
    saved: () => text.get(LAST_CONVERSATION) ?? home,
    /** The addresses in the list of this kind of conversation. `undefined`: the list did not load. */
    listOf: (path: string): { paths?: string[]; isPending: boolean; load: () => Promise<string[] | undefined> } => {
      if (path.startsWith("/groups/"))
        return {
          paths: groupPaths(groups.data),
          isPending: groups.isPending,
          load: async () => groupPaths((await groups.refetch()).data),
        };
      if (path.startsWith("/channels/"))
        return {
          paths: channelPaths(channels.data),
          isPending: channels.isPending,
          load: async () => channelPaths((await channels.refetch()).data),
        };
      return { paths: botPaths, isPending: false, load: async () => botPaths };
    },
    /** The saved address, or the Chief of Staff if it does not exist. If the list cannot load, the page shows the error. */
    openable: (path: string, paths: string[] | undefined) => (!paths || paths.includes(path) ? path : home),
  };
}

/** The address that `/` opens. `null` while the list of the saved conversation loads. */
export function useStartPath(): string | null {
  const conversation = useSavedConversation();
  const saved = conversation.saved();
  const list = conversation.listOf(saved);
  return list.isPending ? null : conversation.openable(saved, list.paths);
}

/**
 * Remembers the open Bot, Group or Channel of this User on this device, and returns the function that
 * opens it again. It is in `UserText`, so sign-out deletes it and no other User reads it.
 */
export function useLastConversation() {
  const intent = usePageIntent();
  const nav = useNavigation();
  const conversation = useSavedConversation();
  const { text } = conversation;

  // Only a conversation that exists: a wrong address must not replace the last one.
  const here = nav.pathname;
  const known = Boolean(conversation.listOf(here).paths?.includes(here));
  useEffect(() => {
    if (known) text.set(LAST_CONVERSATION, here);
  }, [here, known, text]);

  // The User can open another page while a list loads. Then the answer comes too late.
  const visit = useRef(0);
  useEffect(
    () => () => {
      visit.current += 1;
    },
    [here],
  );

  const preload = () => {
    const saved = conversation.saved();
    const list = conversation.listOf(saved);
    if (list.paths) intent(conversation.openable(saved, list.paths));
  };
  const open = async () => {
    const started = visit.current;
    const saved = conversation.saved();
    const list = conversation.listOf(saved);
    // Directly after the start, the list can still load.
    const target = conversation.openable(saved, list.paths ?? (await list.load()));
    if (visit.current === started) nav.navigate(target);
  };
  return { open, preload };
}
