import type { ReactNode } from "react";
import type { ActionProps } from "../../lib/types";

/**
 * The one in-thread card spec: card fill, border, `surface` radius, padding 16, gap 12.
 * Title (14 medium) + optional muted description. Actions right-aligned: secondary (Outline) then primary.
 */
export interface ThreadCardProps {
  title?: ReactNode;
  description?: ReactNode;
  /** Small muted line above the title, for example `Question · 1 of 2`. */
  meta?: ReactNode;
  children?: ReactNode;
  /** Outline action (left of the primary). */
  secondaryAction?: ActionProps;
  /** Primary (Default) action. */
  primaryAction?: ActionProps;
  /** Replaces the action row (for example a spinner while the server answers). */
  footer?: ReactNode;
  /** Right side of the header (for example a collapse button or an `Expired` badge). */
  headerAside?: ReactNode;
  className?: string;
}
