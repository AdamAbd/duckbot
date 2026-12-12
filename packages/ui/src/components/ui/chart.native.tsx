import { View } from "react-native";
import { Text, cn, type BoxProps } from "../../lib/rn";

/**
 * Charts (recharts) are web-only. On native the container keeps its size and shows the legend
 * labels from `config`; screens must not pass recharts elements on native (see apps/mobile/AGENTS.md).
 */
function ChartContainer({ className, config }: BoxProps & { config?: Record<string, { label?: unknown }> }) {
  const labels = Object.values(config ?? {})
    .map((c) => (typeof c.label === "string" ? c.label : null))
    .filter((l): l is string => Boolean(l));
  return (
    <View
      className={cn("aspect-video w-full items-center justify-center rounded-surface border border-border", className)}
    >
      {labels.length > 0 ? <Text className="text-muted-foreground">{labels.join(" · ")}</Text> : null}
    </View>
  );
}
function ChartTooltip(_props: BoxProps) {
  return null;
}
function ChartTooltipContent(_props: BoxProps) {
  return null;
}
function ChartLegend(_props: BoxProps) {
  return null;
}
function ChartLegendContent(_props: BoxProps) {
  return null;
}
function ChartStyle(_props: BoxProps) {
  return null;
}

export { ChartContainer, ChartTooltip, ChartTooltipContent, ChartLegend, ChartLegendContent, ChartStyle };
