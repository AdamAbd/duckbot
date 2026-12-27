import { Pressable, View } from "react-native";
import Svg, { Circle, G } from "react-native-svg";
import { COLOR, Text, cn } from "../../lib/rn";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover.native";
import { Progress } from "../ui/progress.native";
import { Separator } from "../ui/separator.native";
import type { UsagePopoverProps, UsageRingButtonProps, UsageRingProps } from "./usage.types";

/** Segmented usage ring: one arc per limit, filled by the used fraction. Neutral colours only. */
export function UsageRing({ limits, size = 24, className }: UsageRingProps) {
  const count = Math.min(Math.max(limits.length, 1), 3);
  const r = 9;
  const c = 2 * Math.PI * r;
  const gap = count > 1 ? 3 : 0;
  const seg = c / count - gap;
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      className={cn("shrink-0", className)}
      style={{ width: size, height: size }}
    >
      <Svg viewBox="0 0 24 24" width={size} height={size} style={{ transform: [{ rotate: "-90deg" }] }}>
        {Array.from({ length: count }, (_, i) => {
          const used = Math.min(Math.max(limits[i] ?? 0, 0), 1);
          const offset = -i * (seg + gap);
          return (
            <G key={i} fill="none" strokeWidth={3} strokeLinecap="butt">
              <Circle
                cx={12}
                cy={12}
                r={r}
                stroke={COLOR.border}
                strokeDasharray={`${seg} ${c - seg}`}
                strokeDashoffset={offset}
              />
              <Circle
                cx={12}
                cy={12}
                r={r}
                stroke={COLOR.foreground}
                strokeDasharray={`${seg * used} ${c - seg * used}`}
                strokeDashoffset={offset}
              />
            </G>
          );
        })}
      </Svg>
    </View>
  );
}

/** Usage popover body (288): Bots, then Coding agents on a Desktop. No money. */
export function UsagePopoverBody({ botLines, codingAgents, className }: UsagePopoverProps) {
  return (
    <View className={cn("flex-col gap-4", className)}>
      <View className="flex-col gap-1">
        <Text className="font-medium">Bots</Text>
        {botLines.map((line) => (
          <Text key={line} className="text-muted-foreground">
            {line}
          </Text>
        ))}
      </View>
      {codingAgents ? (
        <>
          <Separator />
          <View className="flex-col gap-3">
            <Text className="font-medium">Coding agents on {codingAgents.desktopName}</Text>
            <Text>{codingAgents.agentName}</Text>
            {codingAgents.limits.map((limit) => (
              <View key={limit.label} className="flex-col gap-2">
                <View className="flex-row items-center justify-between">
                  <Text>{limit.label}</Text>
                  <Text className="text-muted-foreground">{Math.round(limit.used * 100)}%</Text>
                </View>
                <Progress value={limit.used * 100} aria-label={limit.label} />
                <Text className="text-muted-foreground">{limit.resets}</Text>
              </View>
            ))}
            <Text className="text-muted-foreground">{codingAgents.checked}</Text>
          </View>
        </>
      ) : null}
    </View>
  );
}

/** Sidebar button with the Usage Ring that opens the Usage popover. */
export function UsageRingButton({ ringLimits, ...popover }: UsageRingButtonProps) {
  return (
    <Popover>
      <PopoverTrigger>
        <Pressable
          role="button"
          aria-label="Usage"
          className="size-9 items-center justify-center rounded-control active:bg-sidebar-accent"
        >
          <UsageRing limits={ringLimits} />
        </Pressable>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-popover gap-0 p-4">
        <UsagePopoverBody {...popover} />
      </PopoverContent>
    </Popover>
  );
}
