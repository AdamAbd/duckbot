import { ChevronRight } from "lucide-react-native";
import { Children } from "react";
import { View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { Spinner } from "../ui/spinner.native";
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "../ui/item.native";
import type { ListCardProps, ListRowProps, ListValueTone, SectionHeaderProps } from "./list.types";

const VALUE_TONE = {
  muted: "text-muted-foreground",
  warning: "text-warning",
  destructive: "text-destructive",
} as const satisfies Record<ListValueTone, string>;

export function ListRow({
  media,
  title,
  description,
  value,
  valueTone = "muted",
  actions,
  stackActionsOnMobile = false,
  chevron = false,
  onSelect,
  actionLabel,
  loading = false,
  loadingLabel = "Loading…",
  className,
}: ListRowProps) {
  const control = stackActionsOnMobile ? null : actions;
  return (
    <Item
      onPress={onSelect}
      disabled={loading}
      accessibilityLabel={loading ? loadingLabel : actionLabel}
      // `border-0`: the border of Item would take the color of the line between two rows.
      className={cn("min-h-12 gap-3 rounded-none border-0 px-3.5 py-[11px]", className)}
    >
      {loading || media ? <ItemMedia>{loading ? <Spinner /> : media}</ItemMedia> : null}
      <ItemContent className="gap-0">
        <ItemTitle>{loading ? loadingLabel : title}</ItemTitle>
        {description ? <ItemDescription>{description}</ItemDescription> : null}
        {stackActionsOnMobile && actions ? <View className="mt-2">{actions}</View> : null}
      </ItemContent>
      {value || control || chevron ? (
        <ItemActions className={value ? "max-w-[60%]" : undefined}>
          {typeof value === "string" || typeof value === "number" ? (
            <Text numberOfLines={1} className={cn("shrink", VALUE_TONE[valueTone])}>
              {value}
            </Text>
          ) : (
            value
          )}
          {control}
          {chevron ? <Icon as={ChevronRight} className="shrink-0" /> : null}
        </ItemActions>
      ) : null}
    </Item>
  );
}

export function ListCard({ children, className }: ListCardProps) {
  return (
    <View
      role="list"
      className={cn("w-full overflow-hidden rounded-surface border border-border bg-card shadow-solid-card", className)}
    >
      {Children.toArray(children).map((row, i) => (
        <View role="listitem" key={i}>
          {i > 0 ? <View className="mx-3.5 h-px bg-divider" /> : null}
          {row}
        </View>
      ))}
    </View>
  );
}

export function SectionHeader({ title, count, action, id, className }: SectionHeaderProps) {
  return (
    <View className={cn("w-full flex-row flex-wrap items-center justify-between gap-x-2", className)}>
      <Text role="heading" nativeID={id} className="min-w-0 shrink font-medium">
        {title}
        {count === undefined ? null : <Text className="text-muted-foreground">{` ${count}`}</Text>}
      </Text>
      {action}
    </View>
  );
}
