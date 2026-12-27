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
  /** A Count Badge, for items that need the User. Zero shows nothing. */
  count?: number;
  /** `lg` is 18 px. Only Desk uses it (OD-10.5). */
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
}

/** Field Legend + Choice Cards, single choice (Policy preset, Vault backend, Routine catch-up). */
export interface ChoiceSectionProps {
  legend: string;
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
  options: FilterOption[];
  value: string;
  onValueChange?: (value: string) => void;
  /** Accessible name, for example `Bot`. */
  label: string;
  className?: string;
}

/** Desk filter bar: Bot filter + Type filter, left-aligned. */
export interface FilterBarProps {
  children: ReactNode;
  className?: string;
}
