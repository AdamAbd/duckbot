import { useMemo, useState } from "react";
import { FlatList, Pressable, View } from "react-native";
import { pickerGroups, useEmojiGroups, type EmojiGroup } from "../../lib/emojis";
import { Text, cn } from "../../lib/rn";
import { Input } from "../ui/input.native";
import type { EmojiPickerProps } from "./emoji-picker.types";

const COLUMNS = 7;
type Row = { key: string; label: string } | { key: string; emojis: EmojiGroup["emojis"] };

/** All emojis with a search. The list draws only the rows on the screen. */
export function EmojiPicker({ recent, selected, onPick, autoFocus, className }: EmojiPickerProps) {
  const groups = useEmojiGroups();
  const [query, setQuery] = useState("");
  const rows = useMemo(
    () =>
      (Array.isArray(groups) ? pickerGroups(groups, query, recent) : []).flatMap(({ label, emojis }): Row[] => [
        { key: label, label },
        ...Array.from({ length: Math.ceil(emojis.length / COLUMNS) }, (_, i) => ({
          key: `${label}.${i}`,
          emojis: emojis.slice(i * COLUMNS, (i + 1) * COLUMNS),
        })),
      ]),
    [groups, query, recent],
  );
  return (
    <View className={cn("gap-2", className)}>
      <Input
        autoFocus={autoFocus}
        value={query}
        onValueChange={setQuery}
        placeholder="Search emojis"
        className="h-11 border-0 bg-muted px-3.5"
        aria-label="Search emojis"
      />
      <FlatList
        data={rows}
        keyExtractor={(row) => row.key}
        keyboardShouldPersistTaps="handled"
        className="flex-1"
        renderItem={({ item: row }) =>
          "label" in row ? (
            <Text className="pt-2 pb-1 text-xs font-medium text-muted-foreground">{row.label}</Text>
          ) : (
            <View className="flex-row">
              {row.emojis.map(({ emoji, name }) => (
                <Pressable
                  key={emoji}
                  role="button"
                  aria-label={name}
                  aria-selected={emoji === selected}
                  onPress={() => onPick(emoji)}
                  style={{ width: `${100 / COLUMNS}%` }}
                  className={cn(
                    "h-12 items-center justify-center rounded-control active:bg-accent",
                    emoji === selected && "bg-accent",
                  )}
                >
                  <Text className="text-2xl">{emoji}</Text>
                </Pressable>
              ))}
            </View>
          )
        }
        ListEmptyComponent={
          <Text className="py-6 text-center text-muted-foreground">
            {groups === "failed" ? "Couldn't load the emojis. Try again." : groups ? "No emojis found" : "Loading…"}
          </Text>
        }
      />
    </View>
  );
}
