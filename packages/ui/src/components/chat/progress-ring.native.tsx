import { ActivityIndicator, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { COLOR } from "../../lib/rn";
import type { ProgressRingProps } from "./progress-ring.types";

const RADIUS = 10;
const LENGTH = 2 * Math.PI * RADIUS;

export function ProgressRing({ value, label, variant = "tile" }: ProgressRingProps) {
  const button = variant === "button";
  const size = button ? 28 : 24;
  const width = button ? 2 : 2.5;
  if (value === undefined) {
    return (
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={label}
        pointerEvents="none"
        className={button ? "absolute inset-0 items-center justify-center" : undefined}
      >
        <ActivityIndicator size={size} color={button ? COLOR.primaryForeground : COLOR.mutedForeground} />
      </View>
    );
  }
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: value }}
      pointerEvents="none"
      className={button ? "absolute inset-0" : undefined}
    >
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Circle
          cx={12}
          cy={12}
          r={RADIUS}
          stroke={button ? COLOR.primaryForeground : COLOR.border}
          strokeOpacity={button ? 0.3 : 1}
          strokeWidth={width}
        />
        <Circle
          cx={12}
          cy={12}
          r={RADIUS}
          stroke={button ? COLOR.primaryForeground : COLOR.mutedForeground}
          strokeWidth={width}
          strokeLinecap="round"
          strokeDasharray={LENGTH}
          strokeDashoffset={LENGTH * (1 - value / 100)}
          rotation={-90}
          origin="12, 12"
        />
      </Svg>
    </View>
  );
}
