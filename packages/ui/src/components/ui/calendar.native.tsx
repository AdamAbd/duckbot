import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  endOfMonth,
  format,
  isAfter,
  isBefore,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import * as React from "react";
import { Pressable, View } from "react-native";
import { Text, call, cn, type BoxProps } from "../../lib/rn";
import { Button } from "./button.native";

type DateRange = { from?: Date; to?: Date };

/** Month grid with the react-day-picker props screens use: `mode`, `selected`, `onSelect`, `month`. */
function Calendar({
  className,
  mode = "single",
  selected,
  onSelect,
  month,
  defaultMonth,
  onMonthChange,
  weekStartsOn = 1,
  disabled,
}: BoxProps & {
  mode?: "single" | "range" | "multiple";
  selected?: Date | DateRange | Date[];
  onSelect?: unknown;
  month?: Date;
  defaultMonth?: Date;
  onMonthChange?: unknown;
  weekStartsOn?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  disabled?: (date: Date) => boolean;
}) {
  const initial =
    month ??
    defaultMonth ??
    (selected instanceof Date ? selected : (selected as DateRange | undefined)?.from) ??
    new Date();
  const [inner, setInner] = React.useState(startOfMonth(initial));
  const shown = month ? startOfMonth(month) : inner;
  const go = (delta: number) => {
    const next = addMonths(shown, delta);
    setInner(next);
    call(onMonthChange, next);
  };
  const start = startOfWeek(shown, { weekStartsOn });
  const total = Math.ceil((differenceInCalendarDays(endOfMonth(shown), start) + 1) / 7) * 7;
  const days = Array.from({ length: total }, (_, i) => addDays(start, i));
  const weeks: Date[][] = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  const range = mode === "range" ? ((selected as DateRange | undefined) ?? {}) : {};
  const isSelected = (d: Date) =>
    mode === "single"
      ? selected instanceof Date && isSameDay(selected, d)
      : mode === "multiple"
        ? Array.isArray(selected) && selected.some((s) => isSameDay(s, d))
        : Boolean((range.from && isSameDay(range.from, d)) || (range.to && isSameDay(range.to, d)));
  const inRange = (d: Date) => Boolean(range.from && range.to && isAfter(d, range.from) && isBefore(d, range.to));
  const pick = (d: Date) => {
    if (mode === "single") call(onSelect, d);
    else if (mode === "multiple") {
      const list = Array.isArray(selected) ? selected : [];
      call(onSelect, list.some((s) => isSameDay(s, d)) ? list.filter((s) => !isSameDay(s, d)) : [...list, d]);
    } else if (!range.from || range.to || isBefore(d, range.from)) call(onSelect, { from: d, to: undefined });
    else call(onSelect, { from: range.from, to: d });
  };
  return (
    <View className={cn("gap-2 p-2", className)}>
      <View className="h-8 flex-row items-center justify-between">
        <Button variant="ghost" size="icon-sm" aria-label="Previous month" onPress={() => go(-1)}>
          <ChevronLeft />
        </Button>
        <Text className="font-medium">{format(shown, "MMMM yyyy")}</Text>
        <Button variant="ghost" size="icon-sm" aria-label="Next month" onPress={() => go(1)}>
          <ChevronRight />
        </Button>
      </View>
      <View className="flex-row">
        {(weeks[0] ?? []).map((d) => (
          <Text key={d.toISOString()} className="flex-1 text-center text-xs text-muted-foreground">
            {format(d, "EEEEEE")}
          </Text>
        ))}
      </View>
      {weeks.map((week) => (
        <View key={week[0]?.toISOString()} className="flex-row">
          {week.map((d) => (
            <CalendarDayButton
              key={d.toISOString()}
              day={d}
              outside={!isSameMonth(d, shown)}
              selected={isSelected(d)}
              middle={inRange(d)}
              today={isSameDay(d, new Date())}
              disabled={disabled?.(d) ?? false}
              onPress={() => pick(d)}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

function CalendarDayButton({
  day,
  outside,
  selected,
  middle,
  today,
  disabled,
  onPress,
  className,
}: BoxProps & {
  day: Date;
  outside?: boolean;
  selected?: boolean;
  middle?: boolean;
  today?: boolean;
  disabled?: boolean;
  onPress?: () => void;
}) {
  return (
    // Shrinks with the cell: a fixed 36 px button overflowed narrow calendars (Routines, 288 wide).
    <View className={cn("min-w-0 flex-1 items-center", middle && "bg-muted")}>
      <Pressable
        disabled={Boolean(disabled)}
        onPress={onPress}
        aria-selected={selected}
        className={cn(
          "aspect-square w-full max-w-9 items-center justify-center rounded-control",
          selected ? "bg-primary" : today ? "bg-muted" : "active:bg-muted",
          Boolean(disabled) && "opacity-50",
          className,
        )}
      >
        <Text
          className={cn(selected ? "text-primary-foreground" : outside ? "text-muted-foreground" : "text-foreground")}
        >
          {format(day, "d")}
        </Text>
      </Pressable>
    </View>
  );
}

export { Calendar, CalendarDayButton };
