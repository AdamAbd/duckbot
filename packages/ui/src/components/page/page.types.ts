import type { ReactNode } from "react";
import type { DuckCharacter } from "../../lib/types";
import type { ListRowProps } from "../list/list.types";

/** Page title (24, the one place for 24 px text) + muted description + right-aligned actions. */
export interface PageHeaderProps {
  /** Leave it out when the Top Bar shows the title. */
  title?: string;
  description?: string;
  /** At most two actions. Page headers use Outline, Size=sm style buttons. */
  actions?: ReactNode;
  className?: string;
}

/**
 * Header of one part of a page feed: `Today` + `Tue 8 Dec`, optional action on the right.
 * Above a List Card, use `SectionHeader`.
 */
export interface GroupHeaderProps {
  label: string;
  meta?: string;
  /** A Count Badge: items that need the User, or the Tasks of one status. Zero shows nothing. */
  count?: number;
  /** `lg` is 18 px. Only Desk (OD-10.5) and Tasks (OD-10.3) use it. */
  size?: "default" | "lg";
  action?: ReactNode;
  className?: string;
}

/** One row of a `ListSection`: the props of `ListRow` and a key. */
export interface ListSectionItem extends ListRowProps {
  id: string;
}

/** Section Header + one List Card of rows (Settings, Memory, Bot, Computer, App pages). */
export interface ListSectionProps {
  legend?: string;
  /** Right side of the header. It shows only with a `legend`. */
  action?: ReactNode;
  items?: ListSectionItem[];
  /** Free content in place of `items`. */
  children?: ReactNode;
  className?: string;
}

export interface ChoiceOption {
  value: string;
  title: string;
  description?: string;
  /** Optional 16 px icon before the title (Policy presets). */
  icon?: ReactNode;
  disabled?: boolean;
  /** Below the card, before the next option: a setting of this option. */
  after?: ReactNode;
}

/** Field Legend + Choice Cards, single choice (Policy preset, Vault backend, Routine catch-up). */
export interface ChoiceSectionProps {
  /** The Bot Panel centers each icon. Computers and folders share one card on web. */
  layout?: "preset" | "rows";
  legend: string;
  /** Right side of the legend: one small button. */
  action?: ReactNode;
  /** Mobile can put the choices in one card with trailing radio buttons. */
  grouped?: boolean;
  options: ChoiceOption[];
  value?: string;
  onValueChange?: (value: string) => void;
  className?: string;
}

export interface FilterOption {
  value: string;
  label: string;
  character?: DuckCharacter;
}

/** Select-trigger filter with a 200 px menu (Bot filter, Type filter). */
export interface FilterSelectProps {
  /** Show only the right-aligned value in a form row. */
  plain?: boolean;
  /** Short choices in a narrow panel. Keep the menu inside the right edge. */
  compactMenu?: boolean;
  options: FilterOption[];
  value: string;
  onValueChange?: (value: string) => void;
  /** Accessible name, for example `Bot`. */
  label: string;
  className?: string;
}
