import { useState } from "react";
import { cn } from "../../lib/cn";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { Button } from "../ui/button";
import type { UsagePopoverProps, UsageRingButtonProps, UsageRingProps } from "./usage.types";

/** Segmented usage ring: one arc per limit, filled by the remaining fraction. Neutral colours only. */
export function UsageRing({ limits, size = 24, className }: UsageRingProps) {
  const count = Math.min(Math.max(limits.length, 1), 3);
  const r = 9;
  const c = 2 * Math.PI * r;
  const gap = count > 1 ? 3 : 0;
  const seg = c / count - gap;
  return (
    <svg
      data-slot="usage-ring"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={cn("shrink-0 -rotate-90", className)}
      aria-hidden
    >
      {Array.from({ length: count }, (_, i) => {
        const left = Math.min(Math.max(limits[i] ?? 0, 0), 1);
        const offset = -i * (seg + gap);
        return (
          <g key={i} fill="none" strokeWidth={3} strokeLinecap="butt">
            <circle
              data-slot="usage-ring-track"
              cx={12}
              cy={12}
              r={r}
              className="stroke-border"
              strokeDasharray={`${seg} ${c - seg}`}
              strokeDashoffset={offset}
            />
            <circle
              data-slot="usage-ring-fill"
              cx={12}
              cy={12}
              r={r}
              className="stroke-foreground"
              strokeDasharray={`${seg * left} ${c - seg * left}`}
              strokeDashoffset={offset}
            />
          </g>
        );
      })}
    </svg>
  );
}

export function UsagePopoverBody({ codingAgents, bots, onOpenUsage, className }: UsagePopoverProps) {
  return (
    <div data-slot="usage-popover" className={cn("flex flex-col gap-4 text-sm", className)}>
      {codingAgents}
      {bots}
      <Button variant="outline" onClick={onOpenUsage}>
        Open Usage
      </Button>
    </div>
  );
}

/** Sidebar button with the Usage Ring that opens the Usage Popover above it. */
export function UsageRingButton({ ringLimits, onOpen, onOpenUsage, ...popover }: UsageRingButtonProps) {
  const [open, setOpen] = useState(false);
  const openUsage = () => {
    setOpen(false);
    onOpenUsage();
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) onOpen?.();
      }}
    >
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label="Usage"
            className="focus-line flex size-9 shrink-0 items-center justify-center rounded-control outline-none hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <UsageRing limits={ringLimits} size={18} />
          </button>
        }
      />
      <PopoverContent
        side="top"
        align="end"
        collisionPadding={16}
        className="max-h-(--available-height) w-mobile-content max-w-[calc(100vw-2rem)] gap-0 overflow-y-auto overscroll-contain p-4"
      >
        <UsagePopoverBody {...popover} onOpenUsage={openUsage} />
      </PopoverContent>
    </Popover>
  );
}
