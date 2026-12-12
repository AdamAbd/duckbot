import type { ReactNode } from "react";

/** Shared contract of `Textarea`. Tightened by hand like `InputProps`. */
export interface TextareaProps {
  className?: string;
  children?: ReactNode;
  value?: string;
  defaultValue?: string;
  placeholder?: string;
  disabled?: boolean;
  rows?: number;
  onValueChange?: (value: string) => void;
  [prop: string]: unknown;
}
