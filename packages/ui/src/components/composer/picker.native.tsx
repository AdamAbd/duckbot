import { FileText, Image } from "lucide-react-native";
import { Pressable, ScrollView, View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { AppLogo } from "../brand/app-logo.native";
import { DuckAvatar } from "../brand/duck-avatar.native";
import type { PickerItem, PickerProps } from "./picker.types";

/**
 * Composer picker (Mention `@` / Skill `/`): Composer width, floating 8 px above it.
 * On mobile a tap picks; `activeIndex` still highlights the first match.
 */
export function Picker({ items, activeIndex, onPick, onHover, emptyLabel = "No matches", className }: PickerProps) {
  const groups: { name: string; rows: { item: PickerItem; index: number }[] }[] = [];
  items.forEach((item, index) => {
    const group = groups.find((g) => g.name === item.group) ?? groups[groups.push({ name: item.group, rows: [] }) - 1]!;
    group.rows.push({ item, index });
  });
  return (
    <View
      role="list"
      className={cn(
        "max-h-52 w-full overflow-hidden rounded-surface border border-alpha-foreground-10 bg-popover shadow-md",
        className,
      )}
    >
      <ScrollView keyboardShouldPersistTaps="always" contentContainerClassName="p-1">
        {items.length === 0 ? <Text className="px-2 py-1.5 text-muted-foreground">{emptyLabel}</Text> : null}
        {groups.map((group) => (
          <View key={group.name} role="group" aria-label={group.name} className="flex-col">
            <Text className="px-2 py-1.5 text-muted-foreground">{group.name}</Text>
            {group.rows.map(({ item, index }) => (
              <Pressable
                key={item.id}
                role="button"
                aria-selected={index === activeIndex}
                onPressIn={() => onHover?.(index)}
                onPress={() => onPick(item)}
                className={cn(
                  "min-h-8 w-full flex-row items-center gap-2 rounded-control px-2 active:bg-accent",
                  index === activeIndex && "bg-muted",
                )}
              >
                {item.character ? <DuckAvatar character={item.character} size={16} /> : null}
                {item.logo ? <AppLogo app={item.logo} /> : null}
                {item.file ? <Icon as={item.file === "image" ? Image : FileText} size={16} /> : null}
                <Text numberOfLines={1} className={item.file ? "min-w-0 shrink" : "shrink-0"}>
                  {item.label}
                </Text>
                {item.description ? (
                  <Text
                    numberOfLines={1}
                    className={cn("text-muted-foreground", item.file ? "shrink-0" : "min-w-0 flex-1")}
                  >
                    {item.description}
                  </Text>
                ) : null}
              </Pressable>
            ))}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
