import { View } from "react-native";
import { Text, cn } from "../../lib/rn";
import { runsChartBars, type RunsChartProps } from "./runs-chart.types";

/** Runs for each day as plain bars. A screen reader reads the text alternative of each bar. */
export function RunsChart({ total, period, bars, className }: RunsChartProps) {
  return (
    <View
      className={cn(
        "w-full flex-col gap-4 rounded-surface border border-border bg-card p-3.5 shadow-solid-card",
        className,
      )}
    >
      <Text className="text-muted-foreground">
        <Text className="text-2xl font-medium text-foreground">{total}</Text> {period}
      </Text>
      <View role="list" aria-label="Runs for each day" className="flex-row">
        {runsChartBars(bars).map((bar) => (
          <View
            key={bar.id}
            accessible
            role="img"
            aria-label={bar.description}
            className="min-w-0 flex-1 flex-col items-center"
          >
            <View className="h-29 w-full flex-col items-center justify-end border-b border-border px-0.5">
              {bar.top ? <Text className="mb-0.5 text-xs">{bar.value}</Text> : null}
              {bar.height > 0 ? (
                <View className="w-full max-w-6 shrink-0 rounded-t-sm bg-foreground" style={{ height: bar.height }} />
              ) : null}
            </View>
            <Text numberOfLines={1} className="mt-2 h-4 w-12 text-center text-xs text-muted-foreground">
              {bar.label}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}
