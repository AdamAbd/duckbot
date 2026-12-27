import type { ReactNode } from "react";

export type ButtonVariant = "default" | "outline" | "secondary" | "ghost" | "destructive" | "danger" | "link";
export type ButtonSize = "default" | "xs" | "sm" | "lg" | "action" | "icon" | "icon-xs" | "icon-sm" | "icon-lg";

/**
 * Shared contract of `Button`. Platform props pass through.
 * Tightened by hand for shared screens (the generator no longer overwrites this file):
 * `onClick` works on web and native; native also accepts `onPress`.
 */
export interface ButtonProps {
  className?: string;
  children?: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  /**
   * The User waits for a server. The button keeps its color, is never narrower, shows a spinner, and ignores
   * each click. It is not dimmed, also when `disabled` is set. Pass `false` when nothing waits, so
   * that a fast second click is also ignored. Not for a button with `asChild`.
   */
  loading?: boolean;
  /** Short label for this state, for example `Connecting…`. Default: the normal label. */
  loadingLabel?: string;
  onClick?: (...args: never[]) => void;
  onPress?: (...args: never[]) => void;
  "aria-label"?: string;
  [prop: string]: unknown;
}

export type ButtonTone = "primary" | "secondary" | "danger";

/**
 * The 44 px button of dialogs and mobile sheets (Figma `Button / Action`). `primary` is the main
 * action, `secondary` is `Cancel`, and `danger` deletes. The parent sets the width.
 */
export interface ButtonActionProps {
  tone?: ButtonTone;
  className?: string;
  children?: ReactNode;
  disabled?: boolean;
  loading?: boolean;
  loadingLabel?: string;
  onClick?: (...args: never[]) => void;
  onPress?: (...args: never[]) => void;
  "aria-label"?: string;
  [prop: string]: unknown;
}

export const ACTION_VARIANT = { primary: "default", secondary: "outline", danger: "danger" } as const;
