import { cn } from "../../lib/cn";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { DuckAvatar } from "../brand/duck-avatar";
import { Button } from "../ui/button";
import { Calendar } from "../ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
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
  const Body = onSelect ? "button" : "div";
  return (
    <div data-slot="agenda-row" data-state={state} className={cn("flex w-full items-start gap-3 text-sm", className)}>
      <span className="w-12 shrink-0 pt-3 text-muted-foreground tabular-nums">{time}</span>
      <Body
        {...(onSelect ? { type: "button" as const, onClick: onSelect } : {})}
        className="flex min-w-0 flex-1 flex-col gap-1 rounded-surface bg-sidebar px-4 py-3 text-left"
      >
        <span className="flex items-center gap-2 font-medium text-foreground">
          <DuckAvatar character={character} size={16} />
          {title}
        </span>
        <span className="pl-6 text-muted-foreground">{[bot, detail].filter(Boolean).join(" · ")}</span>
      </Body>
    </div>
  );
}

export function NowLine({ label, className }: NowLineProps) {
  return (
    <div data-slot="now-line" className={cn("flex w-full items-center gap-2 text-sm font-medium", className)}>
      <span className="shrink-0">{label}</span>
      <span aria-hidden className="h-0.5 flex-1 rounded-full bg-foreground/70" />
    </div>
  );
}

export function DateRangePopover({ from, to, onSelect, className }: DateRangePopoverProps) {
  return (
    <Calendar
      mode="range"
      selected={{ from, to }}
      onSelect={(r) => onSelect?.({ from: r?.from, to: r?.to })}
      className={cn("mx-auto", className)}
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
    <Button variant="outline" size="sm" onClick={rangePopover ? undefined : onOpenRange}>
      <CalendarDays aria-hidden />
      {rangeLabel}
      <ChevronDown aria-hidden />
    </Button>
  );
  return (
    <div data-slot="week-strip" className={cn("flex w-full flex-col gap-3 border-b border-border pb-3", className)}>
      <div className="flex items-center gap-2">
        {filter}
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="icon-sm" aria-label="Previous week" onClick={onPrevious}>
            <ChevronLeft />
          </Button>
          {rangePopover ? (
            <Popover>
              <PopoverTrigger asChild>{rangeButton}</PopoverTrigger>
              <PopoverContent align="end" className="w-popover p-3">
                {rangePopover}
              </PopoverContent>
            </Popover>
          ) : (
            rangeButton
          )}
          <Button variant="ghost" size="icon-sm" aria-label="Next week" onClick={onNext}>
            <ChevronRight />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-sm">
        {days.map((d) => {
          const selected = d.date === selectedDate;
          return (
            <button
              key={d.date}
              type="button"
              aria-current={d.today ? "date" : undefined}
              aria-pressed={selected}
              onClick={() => onSelectDate?.(d.date)}
              className="flex flex-col items-center gap-1.5 rounded-surface hover:bg-muted/60"
            >
              <span className="text-muted-foreground">{d.weekday}</span>
              <span
                className={cn(
                  "relative flex size-7 items-center justify-center rounded-full",
                  d.today && "bg-primary font-medium text-primary-foreground",
                  selected && !d.today && "bg-muted font-medium",
                )}
              >
                {d.day}
                {d.hasRoutines && !d.today ? (
                  <span aria-hidden className="absolute -bottom-1 size-1 rounded-full bg-muted-foreground/60" />
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
