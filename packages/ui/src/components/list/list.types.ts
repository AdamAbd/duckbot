import type { ReactNode } from "react";

/** Color of the value. The text must also say the state: never use color alone. */
export type ListValueTone = "muted" | "warning" | "destructive";

/**
 * One row (Figma `List / Row`): icon, title, description, value, and one control at the end.
 * Put related rows in one `ListCard`.
 */
export interface ListRowProps {
  /** A 16 px icon, or an app logo. */
  media?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Short text before the control, for example `3 of 4 on`. Any other node keeps its own color. */
  value?: ReactNode;
  /** `warning` (orange) only for something that needs the User, and for warnings. Default `muted`. */
  valueTone?: ListValueTone;
  /** The one control: a Switch, a Button, or a Select. Not together with `onSelect`. */
  actions?: ReactNode;
  /** Place a wide control below the text. Only the mobile app does this. */
  stackActionsOnMobile?: boolean;
  /** The row opens something else: a chevron at the end. */
  chevron?: boolean;
  /** Makes the full row one button. */
  onSelect?: () => void;
  /** Accessible name for a row action with a separate description. */
  actionLabel?: string;
  /** Disable the row action and show its progress. */
  loading?: boolean;
  loadingLabel?: string;
  className?: string;
}

/** One card of related rows, with a line between two rows (Figma `List / Card`). */
export interface ListCardProps {
  /** Each child is one row. */
  children?: ReactNode;
  className?: string;
}

/** Title above a card or a grid (Figma `List / Section Header`). */
export interface SectionHeaderProps {
  title: ReactNode;
  /** Quiet number after the title, for example `Connected 4`. */
  count?: number;
  /** One small button, or a short muted text. */
  action?: ReactNode;
  id?: string;
  className?: string;
}
