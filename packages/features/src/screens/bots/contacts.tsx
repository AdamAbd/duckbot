import { useBots, useChannels, useGroups } from "@duckbot/data";
import type { Bot, MemberBot } from "@duckbot/domain";
import type { ContactsSection, DuckCharacter } from "@duckbot/ui";
import { useNavigation } from "../../navigation";

/**
 * M5/M6 Contacts Panel sections (I1): `Bots`, `Groups`, `Channels`. The Chief of Staff stays the
 * pinned tile, so the `Bots` section lists the specialists only. Archived Groups and Channels hide.
 */

export function botCharacter(bot: Pick<Bot, "character"> | Pick<MemberBot, "character"> | undefined): DuckCharacter {
  return bot?.character ?? "chief-of-staff";
}

/** Two ducks for a Group row: the first two members (one duck repeats for a one-Bot list). */
export function pairOf(members: readonly Pick<MemberBot, "character">[]): readonly [DuckCharacter, DuckCharacter] {
  const a = botCharacter(members[0]);
  const b = members[1] ? botCharacter(members[1]) : a;
  return [a, b];
}

export function useContactsSections(): ContactsSection[] {
  const nav = useNavigation();
  const bots = useBots();
  const groups = useGroups();
  const channels = useChannels();
  const path = nav.pathname;
  const specialists = (bots.data ?? []).filter((b) => b.role !== "chief-of-staff");
  const liveGroups = (groups.data ?? []).filter((g) => !g.archived);
  const liveChannels = (channels.data ?? []).filter((c) => !c.archived);
  const sections: ContactsSection[] = [];
  if (specialists.length > 0)
    sections.push({
      label: "Bots",
      rows: specialists.map((b) => {
        const preview = b.status === "paused" ? "Paused" : b.lastReplyPreview || b.description || undefined;
        return {
          id: b.slug,
          kind: "bot" as const,
          name: b.name,
          characters: [botCharacter(b)] as const,
          ...(preview ? { preview } : {}),
          active: path === `/chat/${b.slug}`,
          onSelect: () => nav.navigate(`/chat/${b.slug}`),
        };
      }),
    });
  if (liveGroups.length > 0)
    sections.push({
      label: "Groups",
      rows: liveGroups.map((g) => ({
        id: g.id,
        kind: "group" as const,
        name: g.name,
        characters: pairOf(g.members),
        preview: g.members.map((m) => m.name).join(", "),
        active: path === `/groups/${g.id}`,
        onSelect: () => nav.navigate(`/groups/${g.id}`),
      })),
    });
  if (liveChannels.length > 0)
    sections.push({
      label: "Channels",
      rows: liveChannels.map((c) => ({
        id: c.id,
        kind: "channel" as const,
        name: c.slug,
        ...(c.description ? { preview: c.description } : {}),
        active: path === `/channels/${c.slug}`,
        onSelect: () => nav.navigate(`/channels/${c.slug}`),
      })),
    });
  return sections;
}
