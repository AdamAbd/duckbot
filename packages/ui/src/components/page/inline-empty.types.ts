import type { ReactNode } from "react";

/**
 * Short message in a page, a panel, or a list: nothing here, no match, or it did not load
 * (Figma `Empty / Inline`). For another layout, build it from `Empty`.
 */
export interface InlineEmptyProps {
  title: string;
  description?: string;
  /** For example an `Icon` with `size-6`. */
  icon?: ReactNode;
  /** Puts the icon in a raised circle, or in a small grey one (`muted`). */
  tile?: boolean | "muted";
  /** One action, for example `Try again`. */
  children?: ReactNode;
  className?: string;
}
