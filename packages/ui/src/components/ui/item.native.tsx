import { cva } from "class-variance-authority";
import { Pressable, View, type ViewProps } from "react-native";
import { cn, createBox, createText, pressHandler, textChildren, type BoxProps } from "../../lib/rn";
import { Separator } from "./separator.native";

const itemVariants = cva("w-full flex-row flex-wrap items-center rounded-surface border", {
  variants: {
    variant: { default: "border-transparent", outline: "border-border", muted: "border-transparent bg-alpha-muted-50" },
    size: { default: "gap-2.5 px-3 py-2.5", sm: "gap-2.5 px-3 py-2.5", xs: "gap-2 px-2.5 py-2" },
  },
  defaultVariants: { variant: "default", size: "default" },
});

const ItemGroup = createBox("w-full gap-4");
function ItemSeparator({ className }: BoxProps) {
  return <Separator className={cn("my-0", className)} />;
}

type ItemProps = BoxProps & { variant?: "default" | "outline" | "muted"; size?: "default" | "sm" | "xs" };

/** Row with media, content, actions. Pressable when `onClick` / `onPress` is given. */
function Item({ className, variant = "default", size = "default", children, onClick, onPress, ...props }: ItemProps) {
  const press = pressHandler({ onClick: onClick as never, onPress: onPress as never });
  const classes = cn(itemVariants({ variant, size }), className);
  if (press) {
    return (
      <Pressable
        role="button"
        onPress={press}
        disabled={props.disabled === true}
        accessibilityLabel={typeof props.accessibilityLabel === "string" ? props.accessibilityLabel : undefined}
        className={cn(classes, "active:bg-muted")}
      >
        {textChildren(children)}
      </Pressable>
    );
  }
  return (
    <View className={classes} {...(props as ViewProps)}>
      {textChildren(children)}
    </View>
  );
}

function ItemMedia({
  className,
  variant = "default",
  children,
}: BoxProps & { variant?: "default" | "icon" | "image" }) {
  return (
    <View
      className={cn(
        "shrink-0 items-center justify-center gap-2",
        variant === "image" && "size-10 overflow-hidden rounded-control",
        variant === "icon" && "size-8 rounded-control bg-muted",
        className,
      )}
    >
      {children}
    </View>
  );
}

const ItemContent = createBox("flex-1 gap-1");
const ItemTitle = createText("text-sm font-medium");
function ItemDescription({ className, children }: BoxProps) {
  return textChildren(children, cn("text-sm text-muted-foreground", className));
}
const ItemActions = createBox("flex-row items-center gap-2");
const ItemHeader = createBox("w-full flex-row items-center justify-between gap-2");
const ItemFooter = createBox("w-full flex-row items-center justify-between gap-2");

export {
  Item,
  ItemMedia,
  ItemContent,
  ItemActions,
  ItemGroup,
  ItemSeparator,
  ItemTitle,
  ItemDescription,
  ItemHeader,
  ItemFooter,
};
