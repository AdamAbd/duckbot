import { View, type ViewProps } from "react-native";
import { TextClassContext, cn, createBox, textChildren } from "../../lib/rn";
import type { MarkerContentProps, MarkerProps } from "./marker.types";

function Marker({ className, children, variant = "default", ...props }: MarkerProps) {
  return (
    <View
      className={cn(
        "relative min-h-4 w-full flex-row items-center gap-2",
        variant === "border" && "border-b border-border pb-2",
        className,
      )}
      {...(props as ViewProps)}
    >
      {variant === "separator" && <View className="mr-1 h-px min-w-0 flex-1 bg-border" />}
      <TextClassContext.Provider value="text-muted-foreground">{textChildren(children)}</TextClassContext.Provider>
      {variant === "separator" && <View className="ml-1 h-px min-w-0 flex-1 bg-border" />}
    </View>
  );
}

const MarkerIcon = createBox("size-4 shrink-0 items-center justify-center");

function MarkerContent({ className, children, ...props }: MarkerContentProps) {
  return (
    <View className={cn("min-w-0 shrink", className)} {...(props as ViewProps)}>
      {textChildren(children, "text-center")}
    </View>
  );
}

export { Marker, MarkerContent, MarkerIcon };
