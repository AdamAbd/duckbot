import type { AppLogoName, DuckCharacter } from "../../lib/types";

/** One row of the Mention (`@`) or Skill (`/`) picker: name + one muted line. */
export interface PickerItem {
  id: string;
  label: string;
  description?: string;
  /** Group heading, for example `Bots`, `Apps` or `Skills`. */
  group: string;
  /** Bots show a duck, Apps a logo, Skills nothing. */
  character?: DuckCharacter;
  logo?: AppLogoName;
}

export interface PickerProps {
  items: readonly PickerItem[];
  /** Index of the highlighted row. */
  activeIndex: number;
  onPick: (item: PickerItem) => void;
  onHover?: (index: number) => void;
  /** Shown when no row matches. */
  emptyLabel?: string;
  className?: string;
}
