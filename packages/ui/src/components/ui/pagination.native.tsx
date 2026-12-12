import { ChevronLeft, ChevronRight, MoreHorizontal } from "lucide-react-native";
import { View } from "react-native";
import { COLOR, Text, createBox, type BoxProps } from "../../lib/rn";
import { Button } from "./button.native";

const Pagination = createBox("w-full flex-row justify-center");
const PaginationContent = createBox("flex-row items-center gap-0.5");
const PaginationItem = createBox("");
function PaginationLink({
  children,
  isActive,
  onClick,
  onPress,
  size = "icon",
}: BoxProps & { isActive?: boolean; onClick?: never; onPress?: never; size?: "icon" | "default" }) {
  return (
    <Button variant={isActive ? "outline" : "ghost"} size={size} onClick={onClick} onPress={onPress}>
      {children}
    </Button>
  );
}
function PaginationPrevious({ onClick, onPress }: BoxProps & { onClick?: never; onPress?: never }) {
  return (
    <Button variant="ghost" onClick={onClick} onPress={onPress}>
      <ChevronLeft />
      <Text>Previous</Text>
    </Button>
  );
}
function PaginationNext({ onClick, onPress }: BoxProps & { onClick?: never; onPress?: never }) {
  return (
    <Button variant="ghost" onClick={onClick} onPress={onPress}>
      <Text>Next</Text>
      <ChevronRight />
    </Button>
  );
}
function PaginationEllipsis() {
  return (
    <View className="size-8 items-center justify-center">
      <MoreHorizontal size={16} color={COLOR.foreground} />
    </View>
  );
}

export {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
};
