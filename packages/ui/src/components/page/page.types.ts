import type { ReactNode } from "react";
import type { DuckCharacter } from "../../lib/types";

/** Page title (24, the one place for 24 px text) + muted description + right-aligned actions. */
export interface PageHeaderProps {
  title: string;
  description?: string;
  /** At most two actions. Page headers use Outline, Size=sm style buttons. */
  actions?: ReactNode;
  className?: string;
}

/** Group header in a page list: `Today` + `Tue 8 Dec`, optional action on the right. */
export interface GroupHeaderProps {
  label: string;
  meta?: string;
  action?: ReactNode;
  className?: string;
}

export interface ListSectionItem {
  id: string;
  title: ReactNode;
  description?: ReactNode;
  media?: ReactNode;
  /** Right side: a Switch, a Badge or a button. */
  actions?: ReactNode;
  /** Place wide controls below the label on phones. */
  stackActionsOnMobile?: boolean;
  onSelect?: () => void;
}

/** Field Legend + one Card of Items with separators (Settings, Memory, Bot, Computer, App pages). */
export interface ListSectionProps {
  legend?: string;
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
