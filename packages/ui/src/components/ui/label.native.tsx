import { cn, textChildren } from "../../lib/rn";
import type { LabelProps } from "./label.types";

/** 14 medium label. On native, pair it with the control in a row (no `htmlFor`). */
function Label({ className, children }: LabelProps) {
  return textChildren(children, cn("text-sm font-medium leading-none", className));
}

export { Label };
