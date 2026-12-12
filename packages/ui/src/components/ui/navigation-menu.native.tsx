import { Pressable, View } from "react-native";
import { AnchorContent, AnchorRoot, AnchorTrigger } from "../../lib/rn-popover";
import { cn, createBox, pressHandler, textChildren, type BoxProps } from "../../lib/rn";

/** Desktop site navigation; on native each item with content opens as a popover. */
const NavigationMenu = createBox("flex-row");
const NavigationMenuList = createBox("flex-row items-center gap-1");
function NavigationMenuItem({ children }: BoxProps) {
  return <AnchorRoot>{children}</AnchorRoot>;
}
function NavigationMenuTrigger({ className, children }: BoxProps) {
  return (
    <AnchorTrigger className={cn("h-9 flex-row items-center rounded-control px-2.5", className)}>
      {textChildren(children, "text-sm font-medium")}
    </AnchorTrigger>
  );
}
function NavigationMenuContent({ className, children }: BoxProps) {
  return (
    <AnchorContent align="start" className={cn("p-2", className)}>
      {children}
    </AnchorContent>
  );
}
function NavigationMenuLink({
  className,
  children,
  onClick,
  onPress,
}: BoxProps & { onClick?: never; onPress?: never }) {
  return (
    <Pressable
      onPress={pressHandler({ onClick, onPress })}
      className={cn("gap-1 rounded-control p-2 active:bg-muted", className)}
    >
      {textChildren(children)}
    </Pressable>
  );
}
function NavigationMenuIndicator() {
  return null;
}
function NavigationMenuViewport() {
  return <View />;
}

export {
  NavigationMenu,
  NavigationMenuList,
  NavigationMenuItem,
  NavigationMenuContent,
  NavigationMenuTrigger,
  NavigationMenuLink,
  NavigationMenuIndicator,
  NavigationMenuViewport,
};
