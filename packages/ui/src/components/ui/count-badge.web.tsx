import { cn } from "../../lib/cn";
import type { CountBadgeProps } from "./count-badge.types";

export function CountBadge({ count, label, className }: CountBadgeProps) {
  return (
    <span
      data-slot="count-badge"
      className={cn(
        "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-control bg-count px-1.5 text-xs font-semibold text-count-foreground tabular-nums",
        className,
      )}
    >
      <span aria-hidden={label ? true : undefined}>{count > 99 ? "99+" : count}</span>
      {label ? <span className="sr-only">{label}</span> : null}
    </span>
  );
}
