import { cn } from "../../lib/cn";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { DuckAvatar } from "../brand/duck-avatar";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Calendar } from "../ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import type {
  AgendaRowProps,
  AgendaSectionProps,
  DateRangePopoverProps,
  NowLineProps,
  WeekStripProps,
} from "./routines.types";

export function AgendaSection({ label, meta, count, children, hint, className }: AgendaSectionProps) {
  return (
    <section data-slot="agenda-section" aria-label={label} className={cn("flex w-full flex-col gap-2.5", className)}>
      <div className="flex items-center gap-2">
        <h2 className="text-lg font-semibold text-foreground">{label}</h2>
        {meta ? <span className="text-sm text-muted-foreground">{meta}</span> : null}
        {count === undefined ? null : (
          <Badge variant="secondary" className="min-w-5 px-1.5 tabular-nums">
            {count}
          </Badge>
        )}
      </div>
      {children ? (
        <div
          data-slot="agenda-card"
          className="overflow-hidden rounded-surface border border-border bg-card shadow-solid-card"
        >
          {children}
        </div>
      ) : null}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </section>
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
  const Row = onSelect ? "button" : "div";
  return (
    <>
      {separator ? <div aria-hidden data-slot="agenda-separator" className="mx-3.5 h-px bg-border" /> : null}
      <Row
        data-slot="agenda-row"
        data-state={state}
        {...(onSelect ? { type: "button" as const, onClick: onSelect } : {})}
        className={cn(
          "flex w-full items-start gap-3 px-3.5 py-2.5 text-left text-sm outline-none",
          onSelect && "hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset",
          className,
        )}
      >
        {time ? <span className="w-12 shrink-0 text-muted-foreground tabular-nums">{time}</span> : null}
        <span className="flex shrink-0 self-center">
          <DuckAvatar character={character} size={16} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span
            className={cn("font-medium break-words", state === "done" ? "text-muted-foreground" : "text-foreground")}
          >
            {title}
          </span>
          <span className="text-muted-foreground">{[bot, detail].filter(Boolean).join(" · ")}</span>
        </span>
        {status ? <span className="flex shrink-0 self-center">{status}</span> : null}
      </Row>
    </>
  );
}

/** The current time. It takes the place of the line between two rows. */
export function NowLine({ label, className }: NowLineProps) {
  return (
    <div
      data-slot="now-line"
      className={cn("flex w-full items-center gap-2 px-3.5 py-1 text-xs font-medium", className)}
    >
      <span className="shrink-0">{label}</span>
      <span aria-hidden className="h-0.5 flex-1 rounded-full bg-foreground/20" />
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
  rangePopover,
  className,
}: WeekStripProps) {
  const rangeButton = (
    <Button
      variant="ghost"
      className="-ml-2.5 px-2.5 text-lg font-semibold"
      onClick={rangePopover ? undefined : onOpenRange}
    >
      {rangeLabel}
      <ChevronDown aria-hidden />
    </Button>
  );
  return (
    <div data-slot="week-strip" className={cn("flex w-full flex-col gap-3", className)}>
      <div className="flex items-center gap-2">
        {rangePopover ? (
          <Popover>
            <PopoverTrigger asChild>{rangeButton}</PopoverTrigger>
            <PopoverContent align="start" className="w-popover p-3">
              {rangePopover}
            </PopoverContent>
          </Popover>
        ) : (
          rangeButton
        )}
        <Button variant="outline" size="icon" aria-label="Previous week" className="ml-auto" onClick={onPrevious}>
          <ChevronLeft />
        </Button>
        <Button variant="outline" size="icon" aria-label="Next week" onClick={onNext}>
          <ChevronRight />
        </Button>
      </div>
      <div className="grid grid-cols-7 rounded-surface bg-track p-1 text-center shadow-solid-inset">
        {days.map((d) => {
          // Without a selected day, the strip marks today.
          const marked = selectedDate ? d.date === selectedDate : d.today;
          return (
            <button
              key={d.date}
              type="button"
              aria-label={`${d.weekday} ${d.day}`}
              aria-current={d.today ? "date" : undefined}
              aria-pressed={d.date === selectedDate}
              onClick={() => onSelectDate?.(d.date)}
              className={cn(
                "relative flex flex-col items-center gap-0.5 rounded-lg pt-1.5 pb-2.5 text-muted-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                marked ? "bg-raised-active text-foreground shadow-solid-thumb" : "hover:text-foreground",
              )}
            >
              <span className="text-xs">{d.weekday}</span>
              <span className={cn("text-sm font-medium", d.today && "text-foreground")}>{d.day}</span>
              {d.hasRoutines ? (
                <span aria-hidden className="absolute bottom-1 size-1 rounded-full bg-muted-foreground/60" />
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
