import { ScrollView, View } from "react-native";
import { cn, createBox, textChildren, type BoxProps } from "../../lib/rn";

/** Horizontal scroll keeps wide tables usable on a 358 column. */
function Table({ className, children }: BoxProps) {
  return (
    <ScrollView horizontal className="w-full grow-0">
      <View className={cn("min-w-full", className)}>{children}</View>
    </ScrollView>
  );
}
const TableHeader = createBox("border-b border-border");
const TableBody = createBox("");
const TableFooter = createBox("border-t border-border bg-alpha-muted-50", "font-medium");
const TableRow = createBox("flex-row border-b border-border");
function TableHead({ className, children }: BoxProps) {
  return (
    <View className={cn("h-10 min-w-24 flex-1 justify-center px-2", className)}>
      {textChildren(children, "font-medium")}
    </View>
  );
}
function TableCell({ className, children }: BoxProps) {
  return <View className={cn("min-w-24 flex-1 justify-center p-2", className)}>{textChildren(children)}</View>;
}
function TableCaption({ className, children }: BoxProps) {
  return <View className={cn("mt-4", className)}>{textChildren(children, "text-sm text-muted-foreground")}</View>;
}

export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption };
