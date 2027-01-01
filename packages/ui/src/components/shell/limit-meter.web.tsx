import { cn } from "../../lib/cn";
import type { LimitMeterProps } from "./limit-meter.types";

const percent = (value: number) => `${Math.min(100, Math.max(0, value))}%`;

/** What is left of one limit: a number, a bar, and an even-pace mark. Red shows only at `0% left`. */
export function LimitMeter({
  name,
  label,
  left,
  evenLeft = null,
  detail,
  warning,
  compact,
  className,
}: LimitMeterProps) {
  return (
    <div
      data-slot="limit-meter"
      className={cn(
        "flex flex-col gap-2 px-3.5 py-3.5 text-sm",
        !compact && "md:flex-row md:items-center md:gap-0",
        className,
      )}
    >
      <div className={cn("shrink-0", !compact && "md:w-35")}>
        <p>{name}</p>
        <p className="text-muted-foreground">
          <span className={cn("text-2xl font-medium", left === 0 ? "text-destructive" : "text-foreground")}>
            {left === null ? "Reset" : `${left}%`}
          </span>
          {left === null ? null : " left"}
        </p>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        {left === null ? (
          <div aria-hidden className="h-3 rounded-full bg-track">
            <div className="h-full rounded-full bg-primary/35" />
          </div>
        ) : (
          <div
            role="meter"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={left}
            aria-valuetext={`${left}% left`}
            className="relative h-3 overflow-hidden rounded-full bg-track"
          >
            <div className="h-full rounded-full bg-primary" style={{ width: percent(left) }} />
            {evenLeft === null || left === 0 ? null : (
              <div
                data-slot="even-pace"
                className={cn(
                  "absolute inset-y-0 w-0.5 -translate-x-1/2",
                  evenLeft < left ? "bg-background" : "bg-primary",
                )}
                style={{ left: percent(evenLeft) }}
              />
            )}
          </div>
        )}
        <div className="flex flex-wrap justify-between gap-x-2">
          <p className="text-muted-foreground">{detail}</p>
          {warning ? <p className="text-warning">{warning}</p> : null}
        </div>
      </div>
    </div>
  );
}
