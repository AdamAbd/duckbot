import { View } from "react-native";
import { cn, createBox, createText, type BoxProps } from "../../lib/rn";

const Empty = createBox("w-full min-w-0 flex-1 items-center justify-center gap-4 rounded-surface p-6");
const EmptyHeader = createBox("max-w-sm items-center gap-2");
function EmptyMedia({
  className,
  variant = "default",
  children,
}: BoxProps & { variant?: "default" | "icon" | "tile" }) {
  return (
    <View
      className={cn(
        "mb-2 shrink-0 items-center justify-center",
        variant === "icon" && "size-8 rounded-control bg-muted",
        variant === "tile" && "size-12 rounded-control border border-border bg-raised shadow-solid-raised",
        className,
      )}
    >
      {children}
    </View>
  );
}
const EmptyTitle = createText("text-center text-sm font-medium");
const EmptyDescription = createText("text-center text-sm leading-relaxed text-muted-foreground");
const EmptyContent = createBox("w-full max-w-sm min-w-0 items-center gap-2.5");

export { Empty, EmptyHeader, EmptyTitle, EmptyDescription, EmptyContent, EmptyMedia };
