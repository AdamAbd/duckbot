import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react-native";
import { Pressable, View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { DuckAvatar } from "../brand/duck-avatar.native";
import { Button } from "../ui/button.native";
import { Calendar } from "../ui/calendar.native";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover.native";
import type { AgendaRowProps, DateRangePopoverProps, NowLineProps, WeekStripProps } from "./routines.types";

export function AgendaRow({
  time,
  title,
  bot,
  character,
  detail,
  state = "upcoming",
  onSelect,
  className,
}: AgendaRowProps) {
  const body = (
    <>
      <View className="flex-row items-center gap-2">
        <DuckAvatar character={character} size={16} />
        <Text numberOfLines={1} className="min-w-0 flex-1 font-medium">
          {title}
        </Text>
      </View>
      <Text className="pl-6 text-muted-foreground">{[bot, detail].filter(Boolean).join(" · ")}</Text>
    </>
  );
  const boxClass = "min-w-0 flex-1 flex-col gap-1 rounded-surface bg-sidebar px-4 py-3";
  return (
    <View className={cn("w-full flex-row items-start gap-3", state === "done" && "opacity-60", className)}>
      <Text className="w-12 shrink-0 pt-3 text-muted-foreground">{time}</Text>
      {onSelect ? (
        <Pressable role="button" onPress={onSelect} className={cn(boxClass, "active:bg-sidebar-accent")}>
          {body}
        </Pressable>
      ) : (
        <View className={boxClass}>{body}</View>
      )}
    </View>
  );
}

export function NowLine({ label, className }: NowLineProps) {
  return (
    <View className={cn("w-full flex-row items-center gap-2", className)}>
      <Text className="shrink-0 font-medium">{label}</Text>
      <View className="h-0.5 flex-1 rounded-full bg-foreground opacity-70" />
    </View>
  );
}

export function DateRangePopover({ from, to, onSelect, className }: DateRangePopoverProps) {
  return (
    <Calendar
      mode="range"
      selected={{ from, to }}
      onSelect={(r?: { from?: Date; to?: Date }) => onSelect?.({ from: r?.from, to: r?.to })}
      // Flex cells need a width: content-sized, the grid shrank to ~150 px. 288 = the popover width.
      className={cn("w-full max-w-[288px] self-center", className)}
    />
  );
}

export function WeekStrip({
  days,
  rangeLabel,
  selectedDate,
  onSelectDate,
  onPrevious,
  onNext,
  onOpenRange,
  filter,
  rangePopover,
  className,
}: WeekStripProps) {
  const rangeButton = (
    <Button variant="outline" size="sm" onPress={rangePopover ? undefined : onOpenRange}>
      <Icon as={CalendarDays} />
      {rangeLabel}
      <Icon as={ChevronDown} />
    </Button>
  );
  return (
    <View className={cn("w-full flex-col gap-3 border-b border-border pb-3", className)}>
      <View className="flex-row flex-wrap items-center gap-2">
        {filter}
        <View className="ml-auto flex-row items-center gap-1">
          <Button variant="ghost" size="icon-sm" aria-label="Previous week" onPress={onPrevious}>
            <Icon as={ChevronLeft} />
          </Button>
          {rangePopover ? (
            <Popover>
              <PopoverTrigger>{rangeButton}</PopoverTrigger>
              <PopoverContent align="end" className="w-popover p-3">
                {rangePopover}
              </PopoverContent>
            </Popover>
          ) : (
            rangeButton
          )}
          <Button variant="ghost" size="icon-sm" aria-label="Next week" onPress={onNext}>
            <Icon as={ChevronRight} />
          </Button>
        </View>
      </View>
      <View className="flex-row">
        {days.map((d) => {
          const selected = d.date === selectedDate;
          return (
            <Pressable
              key={d.date}
              role="button"
              aria-selected={selected}
              onPress={() => onSelectDate?.(d.date)}
              className="flex-1 flex-col items-center gap-1.5 rounded-surface py-0.5 active:bg-muted"
            >
              <Text className="text-muted-foreground">{d.weekday}</Text>
              <View
                className={cn(
                  "relative size-7 items-center justify-center rounded-full",
                  d.today && "bg-primary",
                  selected && !d.today && "bg-muted",
                )}
              >
                <Text
                  className={cn(
                    d.today && "font-medium text-primary-foreground",
                    selected && !d.today && "font-medium",
                  )}
                >
                  {d.day}
                </Text>
                {d.hasRoutines && !d.today ? (
                  <View className="absolute -bottom-1 size-1 rounded-full bg-muted-foreground opacity-60" />
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
