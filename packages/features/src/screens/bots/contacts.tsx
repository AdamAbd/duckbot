import {
  useBots,
  useChannels,
  useConversations,
  useGroups,
  useMarkConversationRead,
  usePageVisible,
} from "@duckbot/data";
import { messageTime, type Bot, type ConversationKind, type MemberBot } from "@duckbot/domain";
import type { DuckCharacter, SidebarItem } from "@duckbot/ui";
import { useEffect, useRef } from "react";
import { useUserText } from "../../app/config";
import { homePath, useSession } from "../../app/session";
import { useNavigation } from "../../navigation";

export function botCharacter(bot: Pick<Bot, "character"> | Pick<MemberBot, "character"> | undefined): DuckCharacter {
  return bot?.character ?? "chief-of-staff";
}

/** Two ducks for a Group row: the first two members (one duck repeats for a one-Bot list). */
export function pairOf(members: readonly Pick<MemberBot, "character">[]): readonly [DuckCharacter, DuckCharacter] {
  const a = botCharacter(members[0]);
  const b = members[1] ? botCharacter(members[1]) : a;
  return [a, b];
}

const isLive = (item: { archived: boolean }) => !item.archived;

/**
 * The rows of the sidebar: the Chief of Staff is pinned, then all other Bots, Groups and Channels are
 * `Recent`, the newest message first (without a message: the creation time). Archived Groups and
 * Channels hide. The status is one line: an open Approval, then `Paused`, then the last message.
 */
export function useSidebarRows(): { pinned: SidebarItem[]; recent: SidebarItem[] } {
  const nav = useNavigation();
  const session = useSession();
  const bots = useBots();
  const groups = useGroups();
  const channels = useChannels();
  const conversations = useConversations();
  const visible = usePageVisible();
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
  for (const b of bots.data ?? session.me?.bots ?? []) {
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
      name: c.slug,
      ...row("channel", c, `/channels/${c.slug}`, c.description),
    });
  recent.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { pinned, recent: recent.map(({ at: _, ...item }) => item) };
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

/** The conversations that this User can open. Without a loaded list, `exists` answers `undefined`. */
function useKnownConversations() {
  const session = useSession();
  const bots = useBots();
  const groups = useGroups();
  const channels = useChannels();
  const inGroups = (path: string, list = groups.data) => list?.some((g) => isLive(g) && path === `/groups/${g.id}`);
  const inChannels = (path: string, list = channels.data) =>
    list?.some((c) => isLive(c) && path === `/channels/${c.slug}`);
  return {
    home: homePath(session.me),
    exists: (path: string): boolean | undefined => {
      if (path.startsWith("/groups/")) return inGroups(path);
      if (path.startsWith("/channels/")) return inChannels(path);
      // The session has the Bots, so this list is always there.
      return (bots.data ?? session.me?.bots ?? []).some((b) => path === `/chat/${b.slug}`);
    },
    isLoading: (path: string) =>
      path.startsWith("/groups/") ? groups.isPending : path.startsWith("/channels/") && channels.isPending,
    /** Loads the list again, then answers as `exists`. */
    reload: async (path: string): Promise<boolean | undefined> =>
      path.startsWith("/groups/")
        ? inGroups(path, (await groups.refetch()).data)
        : inChannels(path, (await channels.refetch()).data),
  };
}

/**
 * The address that `/` opens: the last conversation of this User on this device, or the Chief of Staff
 * if it does not exist. `null` while its list loads. If the list cannot load, the page shows the error.
 */
export function useStartPath(): string | null {
  const { home, exists, isLoading } = useKnownConversations();
  const last = useUserText().get(LAST_CONVERSATION);
  if (!last) return home;
  if (isLoading(last)) return null;
  return exists(last) === false ? home : last;
}

/**
 * Remembers the open Bot, Group or Channel of this User on this device, and returns the function that
 * opens it again. It is in `UserText`, so sign-out deletes it and no other User reads it.
 */
export function useLastConversation(): () => Promise<void> {
  const nav = useNavigation();
  const text = useUserText();
  const { home, exists, reload } = useKnownConversations();

  // Only a conversation that exists: a wrong address must not replace the last one.
  const here = nav.pathname;
  const known = Boolean(exists(here));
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

  return async () => {
    const started = visit.current;
    const last = text.get(LAST_CONVERSATION) ?? home;
    // Directly after the start, a list can still load. If it cannot load, the page shows the error.
    const found = exists(last) ?? (await reload(last));
    if (visit.current === started) nav.navigate(found === false ? home : last);
  };
}
