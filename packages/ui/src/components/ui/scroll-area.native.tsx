import { ScrollView } from "react-native";
import { cn, type BoxProps } from "../../lib/rn";

/** Native scroll views draw their own scroll bars. */
function ScrollArea({ className, children, orientation }: BoxProps & { orientation?: "vertical" | "horizontal" }) {
  return (
    <ScrollView horizontal={orientation === "horizontal"} className={cn("flex-1", className)}>
      {children}
    </ScrollView>
  );
}
function ScrollBar(_props: BoxProps) {
  return null;
}

export { ScrollArea, ScrollBar };
