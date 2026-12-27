import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { cn } from "../../lib/rn";
import type { ActionBarProps } from "./action-bar.types";

export function ActionBar({ children, className }: ActionBarProps) {
  const { bottom } = useSafeAreaInsets();
  return (
    <View
      style={{ paddingBottom: bottom + 8 }}
      className={cn("w-full shrink-0 flex-row items-center gap-2 bg-background px-4 pt-2", className)}
    >
      {children}
    </View>
  );
}
