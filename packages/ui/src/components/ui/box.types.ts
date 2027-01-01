import type { KeyboardEvent, ReactNode, Ref } from "react";

/**
 * Shared contract of `Box`: a plain layout container for shared screens (`div` on web, `View` on
 * native). Write the direction you mean (`flex flex-row` or `flex flex-col`): a native `View` is a
 * column by default.
 */
export interface BoxProps {
  className?: string;
  children?: ReactNode;
  id?: string;
  role?: string;
  "aria-label"?: string;
  "data-testid"?: string;
  /** Web only (focus management). Native ignores it. */
  tabIndex?: number;
  /** Web only (Esc handling). Native ignores it. */
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
  /** Web only. */
  ref?: Ref<HTMLDivElement>;
}

/** Shared contract of `Text`: body text, Geist 14 on both platforms unless `className` says otherwise. */
export interface TextProps {
  /** Inline action in native text. */
  role?: "button";
  onPress?: () => void;
  className?: string;
  children?: ReactNode;
  /** Web element. `pre` keeps whitespace (monospace on native). Default `p`. */
  as?: "p" | "span" | "h3" | "pre";
  id?: string;
  "data-testid"?: string;
}

/** Shared contract of `Icon`: a Lucide icon with class-based size and colour on both platforms. */
export interface IconProps {
  /** Native stroke in the Lucide 24-unit view box. */
  strokeWidth?: number;
  // Lucide icon component from `lucide-react` (aliased to `lucide-react-native` on Expo).
  // oxlint-disable-next-line typescript/no-explicit-any
  as: React.ComponentType<any>;
  className?: string;
  /** Fills the shape with the icon color, for example a star that is on. */
  filled?: boolean;
}
