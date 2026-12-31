import { cn } from "../../lib/cn";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { Progress } from "../ui/progress";
import { Separator } from "../ui/separator";
import type { UsagePopoverProps, UsageRingButtonProps, UsageRingProps } from "./usage.types";

/** Segmented usage ring: one arc per limit, filled by the used fraction. Neutral colours only. */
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
        const used = Math.min(Math.max(limits[i] ?? 0, 0), 1);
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
              strokeDasharray={`${seg * used} ${c - seg * used}`}
              strokeDashoffset={offset}
            />
          </g>
        );
      })}
    </svg>
  );
}

/** Usage Ring popover body (288): Bots, then Coding agents on a Desktop. No money. */
export function UsagePopoverBody({ botLines, codingAgents, className }: UsagePopoverProps) {
  return (
    <div data-slot="usage-popover" className={cn("flex flex-col gap-4 text-sm", className)}>
      <div className="flex flex-col gap-1">
        <p className="font-medium">Bots</p>
        {botLines.map((line) => (
          <p key={line} className="text-muted-foreground">
            {line}
          </p>
        ))}
      </div>
      {codingAgents ? (
        <>
          <Separator />
          <div className="flex flex-col gap-3">
            <p className="font-medium">Coding agents on {codingAgents.desktopName}</p>
            <p>{codingAgents.agentName}</p>
            {codingAgents.limits.map((limit) => (
              <div key={limit.label} className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span>{limit.label}</span>
                  <span className="text-muted-foreground tabular-nums">{Math.round(limit.used * 100)}%</span>
                </div>
                <Progress value={limit.used * 100} aria-label={limit.label} />
                <span className="text-muted-foreground">{limit.resets}</span>
              </div>
            ))}
            <p className="text-muted-foreground">{codingAgents.checked}</p>
          </div>
        </>
      ) : null}
    </div>
  );
}

/** Sidebar button with the Usage Ring that opens the Usage Popover above it. */
export function UsageRingButton({ ringLimits, ...popover }: UsageRingButtonProps) {
  return (
    <Popover>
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
      <PopoverContent side="top" align="end" className="w-popover gap-0 p-4">
        <UsagePopoverBody {...popover} />
      </PopoverContent>
    </Popover>
  );
}
