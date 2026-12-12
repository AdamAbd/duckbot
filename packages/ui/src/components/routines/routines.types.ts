import type { DuckCharacter } from "../../lib/types";

export type AgendaRowState = "upcoming" | "done";

/** Routines agenda row: time column, then a muted card with routine name and `Bot · schedule · note`. */
export interface AgendaRowProps {
  time: string;
  title: string;
  bot: string;
  character: DuckCharacter;
  /** Rest of the detail line, for example `Every weekday · Done 08:02`. */
  detail?: string;
  state?: AgendaRowState;
  onSelect?: () => void;
  className?: string;
}

/** A line with the current time, between agenda rows. */
export interface NowLineProps {
  label: string;
  className?: string;
}

export interface WeekDay {
  /** ISO date `2026-12-08`. */
  date: string;
  /** Short weekday, `Mon`. */
  weekday: string;
  /** Day of month, `8`. */
  day: string;
  today?: boolean;
  /** Draw a small dot under the day: it has Routines. */
  hasRoutines?: boolean;
}

/** Routines week strip: Bot filter left, previous / range / next right, then 7 days. */
export interface WeekStripProps {
  days: WeekDay[];
  /** Range label, for example `7 – 13 Dec 2026`. */
  rangeLabel: string;
  selectedDate?: string;
  onSelectDate?: (date: string) => void;
  onPrevious?: () => void;
  onNext?: () => void;
  onOpenRange?: () => void;
  /** Usually a `FilterSelect` with the Bots. */
  filter?: React.ReactNode;
  /** Rendered as the range popover body (see `DateRangePopover`). */
  rangePopover?: React.ReactNode;
  className?: string;
}

/** Date range popover (288): a calendar. */
export interface DateRangePopoverProps {
  from?: Date;
  to?: Date;
  onSelect?: (range: { from?: Date; to?: Date }) => void;
  className?: string;
}
