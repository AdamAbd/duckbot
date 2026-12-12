import { View } from "react-native";
import { cn } from "../../lib/rn";
import type { AspectRatioProps } from "./aspect-ratio.types";

function AspectRatio({ className, ratio = 1, children }: AspectRatioProps) {
  return (
    <View className={cn("w-full", className)} style={{ aspectRatio: typeof ratio === "number" ? ratio : 1 }}>
      {children}
    </View>
  );
}

export { AspectRatio };
