import type { ReactNode } from "react";
import type { DuckCharacter } from "../../lib/types";

export type AgendaRowState = "upcoming" | "done";

/** One part of `/routines` (a day, `Paused`, `Triggers`): a header, one card with the rows, a hint. */
export interface AgendaSectionProps {
  label: string;
  /** Muted text after the label, for example `Tue 8 Dec`. */
  meta?: string;
  count?: number;
  /** `AgendaRow` and `NowLine`. Without rows, the section shows no card. */
  children?: ReactNode;
  /** Muted text below the card. */
  hint?: string;
  className?: string;
}

/** A row in an `AgendaSection`: time, Bot, title, and `Bot · schedule · note`. */
export interface AgendaRowProps {
  /** Not set for a row without a planned time (a paused Routine, a Trigger). */
  time?: string;
  title: string;
  bot: string;
  character: DuckCharacter;
  /** Rest of the detail line, for example `Every weekday · Done 08:02`. */
  detail?: string;
  state?: AgendaRowState;
  /** Draw a line above the row. */
  separator?: boolean;
  /** Right side, for example a `Paused` Badge. */
  status?: ReactNode;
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

/** Routines week strip: range left, previous / next right, then 7 days. */
export interface WeekStripProps {
  days: WeekDay[];
  /** Range label, for example `7 – 13 Dec 2026`. */
  rangeLabel: string;
  selectedDate?: string;
  onSelectDate?: (date: string) => void;
  onPrevious?: () => void;
  onNext?: () => void;
  onOpenRange?: () => void;
  /** Rendered as the range popover body (see `DateRangePopover`). */
  rangePopover?: ReactNode;
  className?: string;
}

/** Date range popover (288): a calendar. */
export interface DateRangePopoverProps {
  from?: Date;
  to?: Date;
  onSelect?: (range: { from?: Date; to?: Date }) => void;
  className?: string;
}
