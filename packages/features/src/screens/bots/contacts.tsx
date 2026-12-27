import { useBots, useChannels, useGroups } from "@duckbot/data";
import type { Bot, MemberBot } from "@duckbot/domain";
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
 * `Recent`. Archived Groups and Channels hide.
 */
export function useSidebarRows(): { pinned: SidebarItem[]; recent: SidebarItem[] } {
  const nav = useNavigation();
  const session = useSession();
  const bots = useBots();
  const groups = useGroups();
  const channels = useChannels();
  const row = (path: string) => ({ active: nav.pathname === path, onSelect: () => nav.navigate(path) });
  const pinned: SidebarItem[] = [];
  const recent: SidebarItem[] = [];
  for (const b of bots.data ?? session.me?.bots ?? []) {
    const preview = b.status === "paused" ? "Paused" : b.lastReplyPreview || b.description;
    (b.role === "chief-of-staff" ? pinned : recent).push({
      id: b.slug,
      kind: "bot",
      name: b.name,
      characters: [botCharacter(b)],
      ...(preview ? { preview } : {}),
      ...row(`/chat/${b.slug}`),
    });
  }
  for (const g of (groups.data ?? []).filter(isLive))
    recent.push({
      id: g.id,
      kind: "group",
      name: g.name,
      characters: pairOf(g.members),
      preview: g.members.map((m) => m.name).join(", "),
      ...row(`/groups/${g.id}`),
    });
  for (const c of (channels.data ?? []).filter(isLive))
    recent.push({
      id: c.id,
      kind: "channel",
      name: c.slug,
      ...(c.description ? { preview: c.description } : {}),
      ...row(`/channels/${c.slug}`),
    });
  return { pinned, recent };
}

const LAST_CONVERSATION = "last-conversation";

/**
 * Remembers the open Bot, Group or Channel of this User on this device, and returns the function that
 * opens it again. It is in `UserText`, so sign-out deletes it and no other User reads it.
 */
export function useLastConversation(): () => Promise<void> {
  const nav = useNavigation();
  const session = useSession();
  const text = useUserText();
  const bots = useBots();
  const groups = useGroups();
  const channels = useChannels();
  const hasBot = (path: string) => (bots.data ?? session.me?.bots ?? []).some((b) => path === `/chat/${b.slug}`);
  const hasGroup = (path: string, list = groups.data) => list?.some((g) => isLive(g) && path === `/groups/${g.id}`);
  const hasChannel = (path: string, list = channels.data) =>
    list?.some((c) => isLive(c) && path === `/channels/${c.slug}`);

  // Only a conversation that exists: a wrong address must not replace the last one.
  const here = nav.pathname;
  const known = Boolean(hasBot(here) || hasGroup(here) || hasChannel(here));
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
    const last = text.get(LAST_CONVERSATION) ?? homePath(session.me);
    // Directly after the start, a list can still load. If it cannot load, the page shows the error.
    let exists: boolean | undefined;
    if (last.startsWith("/groups/")) exists = hasGroup(last) ?? hasGroup(last, (await groups.refetch()).data);
    else if (last.startsWith("/channels/"))
      exists = hasChannel(last) ?? hasChannel(last, (await channels.refetch()).data);
    else exists = hasBot(last);
    if (visit.current === started) nav.navigate(exists === false ? homePath(session.me) : last);
  };
}
