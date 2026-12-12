import { View } from "react-native";
import { cn, createText, type BoxProps } from "../../lib/rn";

function ButtonGroup({
  className,
  children,
  orientation = "horizontal",
}: BoxProps & { orientation?: "horizontal" | "vertical" }) {
  return (
    <View
      role="group"
      className={cn(
        "items-stretch gap-1",
        orientation === "horizontal" ? "flex-row self-start" : "flex-col",
        className,
      )}
    >
      {children}
    </View>
  );
}
function ButtonGroupSeparator({
  className,
  orientation = "vertical",
}: BoxProps & { orientation?: "horizontal" | "vertical" }) {
  return (
    <View className={cn("bg-border", orientation === "vertical" ? "w-px self-stretch" : "h-px w-full", className)} />
  );
}
const ButtonGroupText = createText("rounded-control border border-border bg-muted px-2.5 text-sm font-medium");

export { ButtonGroup, ButtonGroupSeparator, ButtonGroupText };
