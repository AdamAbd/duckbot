import { View, type ViewProps } from "react-native";
import { cn } from "../../lib/rn";
import type { SkeletonProps } from "./skeleton.types";

/** Static muted block (no pulse on native: calm UI). */
function Skeleton({ className, ...props }: SkeletonProps) {
  return <View className={cn("rounded-control bg-muted", className)} {...(props as ViewProps)} />;
}

export { Skeleton };
