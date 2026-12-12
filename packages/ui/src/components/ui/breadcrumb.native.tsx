import { ChevronRight, MoreHorizontal } from "lucide-react-native";
import { Pressable, View } from "react-native";
import { COLOR, Text, cn, createBox, pressHandler, textChildren, type BoxProps } from "../../lib/rn";

const Breadcrumb = createBox("");
const BreadcrumbList = createBox("flex-row flex-wrap items-center gap-1.5", "text-sm text-muted-foreground");
const BreadcrumbItem = createBox("flex-row items-center gap-1");
function BreadcrumbLink({
  className,
  children,
  onClick,
  onPress,
}: BoxProps & { onClick?: never; onPress?: never; href?: string }) {
  return (
    <Pressable onPress={pressHandler({ onClick, onPress })}>
      {textChildren(children, cn("text-sm text-muted-foreground", className))}
    </Pressable>
  );
}
function BreadcrumbPage({ className, children }: BoxProps) {
  return <Text className={cn("text-foreground", className)}>{children}</Text>;
}
function BreadcrumbSeparator({ children }: BoxProps) {
  return <View role="presentation">{children ?? <ChevronRight size={14} color={COLOR.mutedForeground} />}</View>;
}
function BreadcrumbEllipsis() {
  return (
    <View className="size-5 items-center justify-center">
      <MoreHorizontal size={16} color={COLOR.mutedForeground} />
    </View>
  );
}

export {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
  BreadcrumbEllipsis,
};
