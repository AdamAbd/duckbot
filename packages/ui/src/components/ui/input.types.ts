import type { ReactNode } from "react";

/**
 * Shared contract of `Input`. Platform props pass through.
 * Tightened by hand for shared screens: `onValueChange(value)` works on both platforms;
 * web `onChange(event)` gets `{ target: { value } }` on native.
 */
export interface InputProps {
  className?: string;
  children?: ReactNode;
  value?: string;
  defaultValue?: string;
  placeholder?: string;
  type?: "text" | "email" | "password" | "number" | "tel" | "url" | "search" | (string & {});
  disabled?: boolean;
  autoFocus?: boolean;
  onValueChange?: (value: string) => void;
  [prop: string]: unknown;
}
