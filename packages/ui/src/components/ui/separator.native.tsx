import * as SeparatorPrimitive from "@rn-primitives/separator";
import { cn } from "../../lib/rn";
import type { SeparatorProps } from "./separator.types";

function Separator({ className, orientation = "horizontal", decorative = true }: SeparatorProps) {
  const vertical = orientation === "vertical";
  return (
    <SeparatorPrimitive.Root
      decorative={decorative as boolean}
      orientation={vertical ? "vertical" : "horizontal"}
      className={cn("shrink-0 bg-border", vertical ? "w-px self-stretch" : "h-px w-full", className)}
    />
  );
}

export { Separator };
