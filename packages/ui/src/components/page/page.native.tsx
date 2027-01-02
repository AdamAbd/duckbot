import { Fragment } from "react";
import { Pressable, View } from "react-native";
import { Text, cn, textChildren } from "../../lib/rn";
import { DuckAvatar } from "../brand/duck-avatar.native";
import { ListCard, ListRow, SectionHeader } from "../list/list.native";
import { CountBadge } from "../ui/count-badge.native";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group.native";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select.native";
import type {
  ChoiceSectionProps,
  FilterSelectProps,
  GroupHeaderProps,
  ListSectionProps,
  PageHeaderProps,
} from "./page.types";

/** Page title (24, the one place for 24 px text) + muted description + actions. */
export function PageHeader({ title, description, actions, className }: PageHeaderProps) {
  return (
    <View className={cn("w-full flex-row items-start justify-between gap-4", className)}>
      <View className="min-w-0 flex-1 flex-col gap-1">
        {title ? (
          <Text role="heading" className="text-2xl font-semibold tracking-tight">
            {title}
          </Text>
        ) : null}
        {description ? <Text className="text-muted-foreground">{description}</Text> : null}
      </View>
      {actions ? <View className="shrink-0 flex-row items-center gap-2">{actions}</View> : null}
    </View>
  );
}

export function GroupHeader({ label, meta, count, size = "default", action, className }: GroupHeaderProps) {
  const large = size === "lg";
  return (
    <View className={cn("w-full flex-row gap-2", large ? "items-center" : "items-baseline", className)}>
      <Text role="heading" className={large ? "text-lg font-semibold" : "font-medium"}>
        {label}
      </Text>
      {count ? <CountBadge count={count} /> : null}
      {meta ? <Text className="text-muted-foreground">{meta}</Text> : null}
      {action ? <View className="ml-auto">{action}</View> : null}
    </View>
  );
}

/** Section Header + one List Card (Settings, Memory, Bot, Computer, App pages). */
export function ListSection({ legend, action, items, children, className }: ListSectionProps) {
  return (
    <View
      role="group"
      aria-label={typeof legend === "string" ? legend : undefined}
      className={cn("w-full flex-col gap-2", className)}
    >
      {legend ? <SectionHeader title={legend} action={action} /> : null}
      {children ? (
        <View className="overflow-hidden rounded-surface border border-border bg-card shadow-solid-card">
          {textChildren(children)}
        </View>
      ) : (
        <ListCard>
          {items?.map(({ id, ...row }) => (
            <ListRow key={id} {...row} />
          ))}
        </ListCard>
      )}
    </View>
  );
}

export function ChoiceSection({
  legend,
  action,
  grouped,
  layout,
  options,
  value,
  onValueChange,
  className,
}: ChoiceSectionProps) {
  const preset = layout === "preset";
  if (grouped || preset)
    return (
      <View className={cn("w-full gap-2", className)}>
        {!preset && (
          <View className="flex-row items-center justify-between">
            <Text role="heading" className="font-semibold">
              {legend}
            </Text>
            {action}
          </View>
        )}
        <RadioGroup
          aria-label={legend}
          value={value}
          onValueChange={onValueChange}
          className={
            preset ? "gap-2" : "gap-0 overflow-hidden rounded-surface border border-border bg-card shadow-solid-card"
          }
        >
          {options.map((o, index) => (
            <Fragment key={o.value}>
              {!preset && index > 0 ? <View className="mx-3.5 h-px bg-divider" /> : null}
              <Pressable
                role="radio"
                aria-checked={value === o.value}
                aria-disabled={o.disabled}
                disabled={o.disabled}
                onPress={() => onValueChange?.(o.value)}
                className={cn(
                  "min-h-12 flex-row items-center py-2.5 active:bg-muted",
                  preset
                    ? "gap-2.5 rounded-surface border border-border bg-card px-3 shadow-solid-card"
                    : "gap-3 px-3.5",
                  o.disabled && "opacity-50",
                )}
              >
                {o.icon}
                <View className="min-w-0 flex-1">
                  <Text className="font-semibold">{o.title}</Text>
                  {o.description ? <Text className="text-muted-foreground">{o.description}</Text> : null}
                </View>
                <View aria-hidden pointerEvents="none">
                  <RadioGroupItem value={o.value} disabled={o.disabled} className={preset ? "size-4" : "size-4.5"} />
                </View>
              </Pressable>
              {o.after}
            </Fragment>
          ))}
        </RadioGroup>
      </View>
    );
  return (
    <View className={cn("w-full flex-col gap-1.5", className)}>
      <View className="flex-row items-center justify-between gap-2">
        <Text className="font-medium">{legend}</Text>
        {action}
      </View>
      <RadioGroup value={value} onValueChange={onValueChange} className="gap-2">
        {options.map((o) => (
          <Fragment key={o.value}>
            <Pressable
              role="radio"
              aria-checked={value === o.value}
              aria-disabled={o.disabled}
              disabled={o.disabled}
              onPress={() => onValueChange?.(o.value)}
              className={cn(
                "flex-row items-start gap-3 rounded-surface border bg-card p-4 shadow-solid-card",
                value === o.value ? "border-foreground" : "border-border",
                o.disabled && "opacity-50",
              )}
            >
              <RadioGroupItem value={o.value} disabled={o.disabled} className="mt-0.5" />
              {o.icon}
              <View className="min-w-0 flex-1 flex-col gap-1">
                <Text className="font-medium">{o.title}</Text>
                {o.description ? <Text className="text-muted-foreground">{o.description}</Text> : null}
              </View>
            </Pressable>
            {o.after}
          </Fragment>
        ))}
      </RadioGroup>
    </View>
  );
}

export function FilterSelect({
  plain,
  compactMenu,
  options,
  value,
  onValueChange,
  label,
  className,
}: FilterSelectProps) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger
        size="sm"
        plain={plain}
        aria-label={
          plain ? [label, options.find((option) => option.value === value)?.label].filter(Boolean).join(", ") : label
        }
        className={cn(
          plain ? "min-h-12 justify-end border-0 bg-transparent px-0 shadow-none" : compactMenu ? "h-8" : "h-9 px-3",
          className,
        )}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent
        align={compactMenu || plain ? "end" : "start"}
        className={compactMenu ? "w-40" : "w-[200px] min-w-[200px]"}
      >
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
