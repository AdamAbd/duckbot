import type { ReactElement, ReactNode } from "react";
import type { ListValueTone } from "../list/list.types";

export interface CatalogCategory {
  id: string;
  label: string;
}

/** One name that moves at the top. A press searches for it. */
export interface CatalogName {
  label: string;
  /** A 16 px logo or icon. */
  media?: ReactNode;
}

/**
 * Layout of a catalog in Settings: Apps, Skills and Bots. It has the moving names, the categories,
 * the search and `+`. The page gives the cards as children, already filtered. It fills its parent and
 * has its own scroll area, so its page in `tabs.tsx` needs `fill`. On a phone and in a narrow window,
 * the search is at the bottom.
 */
export interface CatalogProps {
  /** Search text. While it is not empty, the names and the categories do not show. */
  search: string;
  onSearchChange: (search: string) => void;
  /** For example `Search 250 apps`. */
  searchLabel: string;
  /** Keep the search field and add button together on wide screens. */
  showSearch?: boolean;
  /** Keep the narrow search bar on a topic page without a wide toolbar. */
  hideWideSearch?: boolean;
  names?: readonly CatalogName[];
  categories?: readonly CatalogCategory[];
  /** `null` is `All`. */
  category?: string | null;
  onCategoryChange?: (category: string | null) => void;
  /** The `+` button or a menu trigger beside the search. */
  add?: { label: string; onAction: () => void } | ReactElement;
  /** Shows gray shapes in place of everything else. */
  loading?: boolean;
  children?: ReactNode;
}

/** Cards below one title, in two columns. A phone and a narrow window have one column. */
export interface CatalogSectionProps {
  /** Align the first heading with the controls when the toolbar has no categories. */
  inlineHeading?: boolean;
  warning?: boolean;
  title: string;
  /** Each child is one card. */
  children?: ReactNode;
}

/** One card: a round picture, the name, a short text, and one control. */
export interface CatalogCardProps {
  /** Without it, the card has no picture. A Skill never has one. */
  media?: ReactNode;
  title: string;
  description?: string;
  /** `destructive` for something that the User must repair. Default `muted`. */
  tone?: ListValueTone;
  action?: ReactNode;
  /** The card opens something. With `action`, the control stays a second button beside it. */
  onSelect?: () => void;
  "data-testid"?: string;
}

/** The names move in three rows. */
export function nameRows(names: readonly CatalogName[]): CatalogName[][] {
  const size = Math.ceil(names.length / 3);
  return [0, 1, 2].map((row) => names.slice(row * size, (row + 1) * size)).filter((row) => row.length > 0);
}
