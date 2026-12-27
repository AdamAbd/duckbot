import type { ReactNode } from "react";

/**
 * Bar at the bottom of a mobile page (Figma `Action Bar`). It holds one main button, or a search field
 * and one round button. Put it below the scroll area. It keeps clear of the system bar.
 */
export interface ActionBarProps {
  /** Controls are 44 px high. The one that fills the row has `flex-1`. */
  children: ReactNode;
  className?: string;
}
