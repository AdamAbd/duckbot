import { cn } from "../../lib/cn";
import { runsChartBars, type RunsChartProps } from "./runs-chart.types";

/** Runs for each day as plain bars. Each bar has a text alternative, also as a tooltip. */
export function RunsChart({ total, period, bars, className }: RunsChartProps) {
  return (
    <div
      data-slot="runs-chart"
      className={cn(
        "flex w-full flex-col gap-4 rounded-surface border border-border bg-card p-3.5 text-card-foreground shadow-solid-card",
        className,
      )}
    >
      <p className="text-sm text-muted-foreground">
        <span className="text-2xl font-medium text-foreground">{total}</span> {period}
      </p>
      <ul role="list" aria-label="Runs for each day" className="flex text-xs">
        {runsChartBars(bars).map((bar) => (
          <li key={bar.id} className="min-w-0 flex-1">
            <div
              role="img"
              aria-label={bar.description}
              title={bar.description}
              className="flex w-full flex-col items-center"
            >
              <div className="flex h-29 w-full flex-col items-center justify-end border-b border-border px-0.5">
                {bar.top ? <span className="mb-0.5">{bar.value}</span> : null}
                {bar.height > 0 ? (
                  <div className="w-full max-w-6 shrink-0 rounded-t-sm bg-foreground" style={{ height: bar.height }} />
                ) : null}
              </div>
              <span className="mt-2 h-4 w-12 text-center whitespace-nowrap text-muted-foreground">{bar.label}</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
