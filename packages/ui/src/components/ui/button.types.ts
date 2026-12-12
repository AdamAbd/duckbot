import type { ReactNode } from "react";

export type ButtonVariant = "default" | "outline" | "secondary" | "ghost" | "destructive" | "link";
export type ButtonSize = "default" | "xs" | "sm" | "lg" | "icon" | "icon-xs" | "icon-sm" | "icon-lg";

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
  onClick?: (...args: never[]) => void;
  onPress?: (...args: never[]) => void;
  "aria-label"?: string;
  [prop: string]: unknown;
}
