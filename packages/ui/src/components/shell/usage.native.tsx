import { useState } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import Svg, { Circle, G } from "react-native-svg";
import { COLOR, cn } from "../../lib/rn";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover.native";
import { Button } from "../ui/button.native";
import type { UsagePopoverProps, UsageRingButtonProps, UsageRingProps } from "./usage.types";

/** Segmented usage ring: one arc per limit, filled by the remaining fraction. Neutral colours only. */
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
          const left = Math.min(Math.max(limits[i] ?? 0, 0), 1);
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
                strokeDasharray={`${seg * left} ${c - seg * left}`}
                strokeDashoffset={offset}
              />
            </G>
          );
        })}
      </Svg>
    </View>
  );
}

export function UsagePopoverBody({ codingAgents, bots, onOpenUsage, className }: UsagePopoverProps) {
  return (
    <View className={cn("flex-col gap-4", className)}>
      {codingAgents}
      {bots}
      <Button variant="outline" onClick={onOpenUsage}>
        Open Usage
      </Button>
    </View>
  );
}

/** Sidebar button with the Usage Ring that opens the Usage popover. */
export function UsageRingButton({ ringLimits, onOpen, onOpenUsage, ...popover }: UsageRingButtonProps) {
  const { height } = useWindowDimensions();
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
      <PopoverTrigger>
        <Pressable
          role="button"
          aria-label="Usage"
          className="size-9 items-center justify-center rounded-control active:bg-sidebar-accent"
        >
          <UsageRing limits={ringLimits} size={18} />
        </Pressable>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-mobile-content gap-0 p-4">
        <ScrollView style={{ maxHeight: height * 0.75 }}>
          <UsagePopoverBody {...popover} onOpenUsage={openUsage} />
        </ScrollView>
      </PopoverContent>
    </Popover>
  );
}
