import { cn } from "../../lib/cn";
import type { ActionBarProps } from "./action-bar.types";

export function ActionBar({ children, className }: ActionBarProps) {
  return (
    <div
      data-slot="action-bar"
      className={cn(
        "flex w-full shrink-0 items-center gap-2 bg-background px-4 pt-2 pb-[calc(env(safe-area-inset-bottom)+8px)]",
        className,
      )}
    >
      {children}
    </div>
  );
}
