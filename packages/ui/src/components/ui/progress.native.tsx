import { View } from "react-native";
import { cn } from "../../lib/rn";
import type { ProgressProps } from "./progress.types";

/** 4 px track, primary fill. `value` is 0–100 like Radix. */
function Progress({ className, value }: ProgressProps) {
  const pct = Math.max(0, Math.min(100, typeof value === "number" ? value : 0));
  return (
    <View
      role="progressbar"
      aria-valuenow={pct}
      className={cn("h-1 w-full overflow-hidden rounded-full bg-track", className)}
    >
      <View className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
    </View>
  );
}

export { Progress };
