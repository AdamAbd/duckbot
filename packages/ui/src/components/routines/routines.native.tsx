import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { Pressable, View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { DuckAvatar } from "../brand/duck-avatar.native";
import { CountBadge } from "../ui/count-badge.native";
import { Button } from "../ui/button.native";
import { Calendar } from "../ui/calendar.native";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover.native";
import type {
  AgendaRowProps,
  AgendaSectionProps,
  DateRangePopoverProps,
  NowLineProps,
  WeekStripProps,
} from "./routines.types";

export function AgendaSection({ label, meta, count, children, hint, className }: AgendaSectionProps) {
  return (
    <View className={cn("w-full flex-col gap-2", className)}>
      <View className="flex-row items-center gap-2">
        <Text role="heading" className="text-lg font-semibold">
          {label}
        </Text>
        {meta ? <Text className="text-muted-foreground">{meta}</Text> : null}
        {count === undefined ? null : <CountBadge count={count} />}
      </View>
      {children ? (
        <View
          data-slot="agenda-card"
          className="overflow-hidden rounded-surface border border-border bg-card shadow-solid-card"
        >
          {children}
        </View>
      ) : null}
      {hint ? <Text className="text-xs text-muted-foreground">{hint}</Text> : null}
    </View>
  );
}

export function AgendaRow({
  time,
  title,
  bot,
  character,
  detail,
  state = "upcoming",
  separator,
  status,
  onSelect,
  className,
}: AgendaRowProps) {
  const body = (
    <>
      {time ? <Text className="mr-0.5 min-w-12 shrink-0 text-muted-foreground">{time}</Text> : null}
      <View className="shrink-0 self-center">
        <DuckAvatar character={character} size={16} />
      </View>
      <View className="min-w-0 flex-1 flex-col">
        <Text className={cn("font-semibold", state === "done" && "text-muted-foreground")}>{title}</Text>
        <Text className="text-muted-foreground">{[bot, detail].filter(Boolean).join(" · ")}</Text>
      </View>
      {status ? <View className="shrink-0 self-center">{status}</View> : null}
    </>
  );
  const rowClass = cn("w-full flex-row items-start gap-2.5 py-2.5", time ? "px-3.5" : "px-3", className);
  return (
    <>
      {separator ? <View data-slot="agenda-separator" className="mx-3.5 h-px bg-border" /> : null}
      {onSelect ? (
        <Pressable role="button" onPress={onSelect} className={cn(rowClass, "active:bg-muted")}>
          {body}
        </Pressable>
      ) : (
        <View className={rowClass}>{body}</View>
      )}
    </>
  );
}

/** The current time. It takes the place of the line between two rows. */
export function NowLine({ label, className }: NowLineProps) {
  return (
    <View className={cn("w-full flex-row items-center gap-2 px-3.5 py-1", className)}>
      <Text className="shrink-0 text-xs font-medium">{label}</Text>
      <View className="h-0.5 flex-1 rounded-full bg-foreground opacity-20" />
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
  rangePopover,
  className,
}: WeekStripProps) {
  const rangeButton = (
    <Button
      variant="ghost"
      className="h-auto min-h-8 max-w-full shrink justify-start px-0"
      onPress={rangePopover ? undefined : onOpenRange}
    >
      <Text className="shrink text-lg font-semibold">{rangeLabel}</Text>
    </Button>
  );
  return (
    <View className={cn("w-full flex-col gap-3", className)}>
      <View className="flex-row items-center gap-2">
        {rangePopover ? (
          <Popover>
            <PopoverTrigger className="min-w-0 shrink self-center">{rangeButton}</PopoverTrigger>
            <PopoverContent align="start" className="w-popover p-3">
              {rangePopover}
            </PopoverContent>
          </Popover>
        ) : (
          rangeButton
        )}
        <View className="ml-auto shrink-0 flex-row items-center gap-2">
          <Button variant="outline" size="icon" aria-label="Previous week" onPress={onPrevious}>
            <Icon as={ChevronLeft} />
          </Button>
          <Button variant="outline" size="icon" aria-label="Next week" onPress={onNext}>
            <Icon as={ChevronRight} />
          </Button>
        </View>
      </View>
      <View className="flex-row rounded-surface bg-track p-1 shadow-solid-inset">
        {days.map((d) => {
          // Without a selected day, the strip marks today.
          const marked = selectedDate ? d.date === selectedDate : d.today;
          return (
            <Pressable
              key={d.date}
              role="button"
              aria-label={`${d.weekday} ${d.day}${d.today ? ", today" : ""}`}
              aria-selected={d.date === selectedDate}
              onPress={() => onSelectDate?.(d.date)}
              className={cn(
                "relative flex-1 flex-col items-center gap-0.5 rounded-lg pt-1.5 pb-2.5",
                marked ? "bg-raised-active shadow-solid-thumb" : "active:bg-muted",
              )}
            >
              <Text className={cn("text-xs", !marked && "text-muted-foreground")}>{d.weekday}</Text>
              <Text className={cn("font-semibold", !marked && !d.today && "text-muted-foreground")}>{d.day}</Text>
              {d.hasRoutines ? (
                <View className="absolute bottom-1 size-1 rounded-full bg-muted-foreground opacity-60" />
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
