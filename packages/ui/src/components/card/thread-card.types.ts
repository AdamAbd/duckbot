import type { ReactNode } from "react";
import type { ActionProps } from "../../lib/types";

/** At most two buttons, from the left: the main action first. */
export interface CardActionsProps {
  /** Outline action, second. */
  secondaryAction?: ActionProps;
  /** Main action, first. */
  primaryAction?: ActionProps;
  /** The card does not wait for the User: a raised main action and a plain second one. */
  quiet?: boolean;
  className?: string;
}

/**
 * The one in-thread card spec: card fill, one line, small shadow, `surface` radius, padding 16, gap 12.
 * Title (14 medium) + optional muted description, then `CardActions`.
 */
export interface ThreadCardProps {
  /** Subtle outer frame around a raised Approval, account list or email preview. */
  framed?: boolean;
  title?: ReactNode;
  description?: ReactNode;
  /** Small muted line above the title, for example `Question · 1 of 2`. */
  meta?: ReactNode;
  children?: ReactNode;
  secondaryAction?: ActionProps;
  primaryAction?: ActionProps;
  /** See `quiet` of `CardActions`. */
  quietActions?: boolean;
  /** `lg` is 16 px. Only the Desk Card uses it (OD-10.5). */
  titleSize?: "default" | "lg";
  /** Replaces the action row (for example a spinner while the server answers). */
  footer?: ReactNode;
  /** Right side of the header (for example a collapse button or an `Expired` badge). */
  headerAside?: ReactNode;
  className?: string;
}
