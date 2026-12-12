import { View } from "react-native";
import { cn, type BoxProps } from "../../lib/rn";

/** No drag-resize on phones: panels stack and share the space. */
function ResizablePanelGroup({
  className,
  children,
  orientation,
  direction,
}: BoxProps & { orientation?: string; direction?: string }) {
  const vertical = (orientation ?? direction) === "vertical";
  return <View className={cn("flex-1", vertical ? "flex-col" : "flex-row", className)}>{children}</View>;
}
function ResizablePanel({ className, children }: BoxProps) {
  return <View className={cn("flex-1", className)}>{children}</View>;
}
function ResizableHandle({ className }: BoxProps & { withHandle?: boolean }) {
  return <View className={cn("bg-border", "w-px self-stretch", className)} />;
}

export { ResizableHandle, ResizablePanel, ResizablePanelGroup };
