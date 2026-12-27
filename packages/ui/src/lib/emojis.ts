import { useEffect, useState } from "react";

/** Web: the font of the app has black outlines for many emojis, so the emoji font of the system must come first. */
export const EMOJI_FONT =
  "[font-family:'Apple_Color_Emoji','Segoe_UI_Emoji','Noto_Color_Emoji',sans-serif] [font-variant-emoji:emoji]";

export interface EmojiGroup {
  label: string;
  emojis: ReadonlyArray<{ emoji: string; name: string }>;
}

let list: Promise<EmojiGroup[]> | undefined;

/** The full list is a separate chunk. It loads only when the User opens the picker. */
export function loadEmojis(): Promise<EmojiGroup[]> {
  list ??= import("./emojis.gen").then(({ EMOJI_GROUPS }) =>
    EMOJI_GROUPS.map(([label, emojis]) => ({
      label,
      emojis: emojis.split("\n").map((line) => {
        const at = line.indexOf(" ");
        return { emoji: line.slice(0, at), name: line.slice(at + 1) };
      }),
    })),
  );
  // The next open tries again.
  list.catch(() => (list = undefined));
  return list;
}

/** The full list. `null`: it still loads. */
export function useEmojiGroups(): EmojiGroup[] | "failed" | null {
  const [groups, setGroups] = useState<EmojiGroup[] | "failed" | null>(null);
  useEffect(() => {
    let open = true;
    loadEmojis().then(
      (loaded) => open && setGroups(loaded),
      () => open && setGroups("failed"),
    );
    return () => {
      open = false;
    };
  }, []);
  return groups;
}

/** The groups that the picker shows: the recent emojis first, or one group with the results. */
export function pickerGroups(groups: readonly EmojiGroup[], query: string, recent: readonly string[]): EmojiGroup[] {
  // `smile` must also find `smiling`.
  const words = query
    .toLowerCase()
    .split(/[\s:_-]+/)
    .filter(Boolean)
    .map((word) => (word.length > 3 ? word.replace(/e$/, "") : word));
  const all = groups.flatMap((group) => group.emojis);
  if (words.length > 0) {
    const emojis = all.filter(({ emoji, name }) => {
      const parts = name.toLowerCase().split(/[\s:-]+/);
      return emoji === query.trim() || words.every((word) => parts.some((part) => part.startsWith(word)));
    });
    return emojis.length > 0 ? [{ label: "Results", emojis }] : [];
  }
  const names = new Map(all.map(({ emoji, name }) => [emoji, name]));
  const used = recent.map((emoji) => ({ emoji, name: names.get(emoji) ?? emoji }));
  return [...(used.length > 0 ? [{ label: "Recent", emojis: used }] : []), ...groups];
}
