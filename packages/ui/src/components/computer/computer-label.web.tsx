import { cn } from "../../lib/cn";
import { COMPUTER_COLOR, type ComputerDotProps, type ComputerLabelProps } from "./computer-label.types";

/** Only for a row that has the name of the computer as its title. */
export function ComputerDot({ color }: ComputerDotProps) {
  return color ? (
    <span aria-hidden className="flex h-5 items-center">
      <span data-color={color} className={cn("size-2 rounded-full", COMPUTER_COLOR[color])} />
    </span>
  ) : null;
}

/** Only `span`, so that it can be in the description of a row. */
export function ComputerLabel({ name, color, state, className }: ComputerLabelProps) {
  return (
    <span data-slot="computer-label" className={cn("flex w-full min-w-0 items-center gap-1.5", className)}>
      {color ? (
        <span aria-hidden data-color={color} className={cn("size-2 shrink-0 rounded-full", COMPUTER_COLOR[color])} />
      ) : null}
      <span title={name} dir="auto" className="min-w-0 truncate">
        {name}
      </span>
      {state ? <span className="shrink-0">{`· ${state}`}</span> : null}
    </span>
  );
}
