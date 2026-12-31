import { View } from "react-native";
import { Text, cn } from "../../lib/rn";
import type { CountBadgeProps } from "./count-badge.types";

export function CountBadge({ count, label, className }: CountBadgeProps) {
  return (
    <View
      className={cn(
        "min-h-5 min-w-5 shrink-0 flex-row items-center justify-center rounded-control bg-count px-1.5",
        className,
      )}
    >
      <Text aria-label={label} className="text-xs font-semibold text-count-foreground">
        {count > 99 ? "99+" : String(count)}
      </Text>
    </View>
  );
}
