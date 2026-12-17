import { Pressable, View } from "react-native";
import { Text, cn, textChildren } from "../../lib/rn";
import { DuckAvatar } from "../brand/duck-avatar.native";
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "../ui/item.native";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group.native";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select.native";
import type {
  ChoiceSectionProps,
  FilterBarProps,
  FilterSelectProps,
  GroupHeaderProps,
  ListSectionItem,
  ListSectionProps,
  PageHeaderProps,
} from "./page.types";

/** Page title (24, the one place for 24 px text) + muted description + actions. */
export function PageHeader({ title, description, actions, className }: PageHeaderProps) {
  return (
    <View className={cn("w-full flex-row items-start justify-between gap-4", className)}>
      <View className="min-w-0 flex-1 flex-col gap-1">
        <Text role="heading" className="text-2xl font-semibold tracking-tight">
          {title}
        </Text>
        {description ? <Text className="text-muted-foreground">{description}</Text> : null}
      </View>
      {actions ? <View className="shrink-0 flex-row items-center gap-2">{actions}</View> : null}
    </View>
  );
}

export function GroupHeader({ label, meta, action, className }: GroupHeaderProps) {
  return (
    <View className={cn("w-full flex-row items-baseline gap-2", className)}>
      <Text className="font-medium">{label}</Text>
      {meta ? <Text className="text-muted-foreground">{meta}</Text> : null}
      {action ? <View className="ml-auto">{action}</View> : null}
    </View>
  );
}

function ListRow({ item, first }: { item: ListSectionItem; first: boolean }) {
  return (
    <Item
      size="sm"
      onPress={item.onSelect}
      // `border-0` first: Item's own 1 px border on every side would otherwise take the separator colour.
      className={cn("rounded-none border-0 px-4 py-3", !first && "border-t border-border")}
    >
      {item.media ? <ItemMedia>{item.media}</ItemMedia> : null}
      <ItemContent>
        <ItemTitle>{item.title}</ItemTitle>
        {item.description ? <ItemDescription>{item.description}</ItemDescription> : null}
        {item.stackActionsOnMobile ? item.actions : null}
      </ItemContent>
      {!item.stackActionsOnMobile && item.actions ? <ItemActions>{item.actions}</ItemActions> : null}
    </Item>
  );
}

/** Legend + one card of rows with separators (Settings, Memory, Bot, Computer, App pages). */
export function ListSection({ legend, items, children, className }: ListSectionProps) {
  return (
    <View className={cn("w-full flex-col gap-1.5", className)}>
      {legend ? <Text className="font-medium">{legend}</Text> : null}
      <View className="overflow-hidden rounded-surface border border-border bg-card">
        {children
          ? textChildren(children)
          : items?.map((item, i) => <ListRow key={item.id} item={item} first={i === 0} />)}
      </View>
    </View>
  );
}

export function ChoiceSection({ legend, options, value, onValueChange, className }: ChoiceSectionProps) {
  return (
    <View className={cn("w-full flex-col gap-1.5", className)}>
      <Text className="font-medium">{legend}</Text>
      <RadioGroup value={value} onValueChange={onValueChange} className="gap-2">
        {options.map((o) => (
          <Pressable
            key={o.value}
            role="radio"
            aria-checked={value === o.value}
            onPress={() => onValueChange?.(o.value)}
            className={cn(
              "flex-row items-start gap-3 rounded-surface border bg-card p-4",
              value === o.value ? "border-foreground" : "border-border",
            )}
          >
            <RadioGroupItem value={o.value} className="mt-0.5" />
            <View className="min-w-0 flex-1 flex-col gap-1">
              <Text className="font-medium">{o.title}</Text>
              {o.description ? <Text className="text-muted-foreground">{o.description}</Text> : null}
            </View>
          </Pressable>
        ))}
      </RadioGroup>
    </View>
  );
}

export function FilterSelect({ options, value, onValueChange, label, className }: FilterSelectProps) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger size="sm" aria-label={label} className={cn("h-9 px-3", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="w-[200px] min-w-[200px]">
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value} label={o.label}>
            {o.character ? <DuckAvatar character={o.character} size={16} /> : null}
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function FilterBar({ children, className }: FilterBarProps) {
  return <View className={cn("w-full flex-row flex-wrap items-center gap-2", className)}>{children}</View>;
}
