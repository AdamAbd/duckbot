import { View, type DimensionValue } from "react-native";
import { Text, cn } from "../../lib/rn";
import type { LimitMeterProps } from "./limit-meter.types";

const percent = (value: number): DimensionValue => `${Math.min(100, Math.max(0, value))}%`;

/** What is left of one limit: a number, a bar, and an even-pace mark. Red shows only at `0% left`. */
export function LimitMeter({ name, label, left, evenLeft = null, detail, warning, className }: LimitMeterProps) {
  return (
    <View className={cn("flex-col gap-2 px-3.5 py-3.5", className)}>
      <View>
        <Text>{name}</Text>
        <Text className={left === 0 ? "text-destructive" : "text-muted-foreground"}>
          <Text className={cn("text-2xl font-medium", left === 0 ? "text-destructive" : "text-foreground")}>
            {left === null ? "Reset" : `${left}%`}
          </Text>
          {left === null ? null : " left"}
        </Text>
      </View>
      {left === null ? (
        <View importantForAccessibility="no-hide-descendants" className="h-3 rounded-full bg-muted-foreground/60" />
      ) : (
        <View
          accessible
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={left}
          aria-valuetext={`${left}% left`}
          className="relative h-3 overflow-hidden rounded-full bg-track"
        >
          <View className="h-full rounded-full bg-foreground" style={{ width: percent(left) }} />
          {evenLeft === null || left === 0 ? null : (
            <View
              testID="even-pace"
              className={cn("absolute inset-y-0 -ml-px w-0.5", evenLeft < left ? "bg-card" : "bg-foreground")}
              style={{ left: percent(evenLeft) }}
            />
          )}
        </View>
      )}
      <View className="flex-row flex-wrap justify-between gap-x-4">
        <Text className="text-muted-foreground">{detail}</Text>
        {warning ? <Text className="text-warning">{warning}</Text> : null}
      </View>
    </View>
  );
}
