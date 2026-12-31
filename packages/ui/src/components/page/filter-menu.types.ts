import type { FilterOption } from "./page.types";

/** One single-choice part of the menu, for example `Bot`. */
export interface FilterMenuGroup {
  label: string;
  options: readonly FilterOption[];
  value: string;
  onValueChange: (value: string) => void;
}

/** One icon button in the Top Bar that opens all filters of a page. */
export interface FilterMenuProps {
  /** Accessible name of the button. */
  label: string;
  groups: readonly FilterMenuGroup[];
  /** Use the wide web menu for long filter names. */
  wide?: boolean;
}
