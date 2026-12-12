import * as React from "react";
import { Pressable, View, type ViewProps } from "react-native";
import { TextClassContext, cn, pressHandler, textChildren, type PressProps } from "../../lib/rn";
import type {
  BubbleContentProps,
  BubbleGroupProps,
  BubbleProps,
  BubbleReactionsProps,
  BubbleVariant,
} from "./bubble.types";

const CONTENT: Record<BubbleVariant, string> = {
  default: "bg-primary",
  secondary: "bg-secondary",
  muted: "bg-muted",
  tinted: "bg-mix-primary-tint",
  outline: "border-border bg-background",
  ghost: "rounded-none bg-transparent p-0",
  destructive: "bg-alpha-destructive-10",
};

const TEXT: Record<BubbleVariant, string> = {
  default: "text-primary-foreground",
  secondary: "text-secondary-foreground",
  muted: "text-foreground",
  tinted: "text-foreground",
  outline: "text-foreground",
  ghost: "text-foreground",
  destructive: "text-destructive",
};

const BubbleContext = React.createContext<BubbleVariant>("default");

function BubbleGroup({ className, children, ...props }: BubbleGroupProps) {
  return (
    <View className={cn("min-w-0 flex-col gap-2", className)} {...(props as ViewProps)}>
      {children}
    </View>
  );
}

function Bubble({
  className,
  children,
  variant = "default",
  align,
  ...props
}: BubbleProps & { align?: "start" | "end" }) {
  return (
    <BubbleContext.Provider value={variant}>
      <View
        className={cn(
          "relative min-w-0 flex-col gap-1",
          variant === "ghost" ? "max-w-full" : "max-w-[80%]",
          align === "end" ? "self-end" : "self-start",
          className,
        )}
        {...(props as ViewProps)}
      >
        {children}
      </View>
    </BubbleContext.Provider>
  );
}

function BubbleContent({ className, children, onPress, onClick, ...props }: BubbleContentProps & PressProps) {
  const variant = React.useContext(BubbleContext);
  const press = pressHandler({ onPress, onClick });
  const classes = cn(
    "max-w-full min-w-0 overflow-hidden rounded-bubble border border-transparent px-3 py-2.5 active:opacity-80",
    CONTENT[variant],
    className,
  );
  const body = (
    <TextClassContext.Provider value={cn("leading-[22.75px]", TEXT[variant])}>
      {textChildren(children)}
    </TextClassContext.Provider>
  );
  return press ? (
    <Pressable className={classes} onPress={press} {...(props as ViewProps)}>
      {body}
    </Pressable>
  ) : (
    <View className={classes} {...(props as ViewProps)}>
      {body}
    </View>
  );
}

function BubbleReactions({ className, children, side = "bottom", align = "end", ...props }: BubbleReactionsProps) {
  return (
    <View
      className={cn(
        "absolute z-10 flex-row items-center gap-1 rounded-full border-2 border-card bg-muted px-1.5 py-0.5",
        side === "top" ? "-top-3" : "-bottom-3",
        align === "start" ? "left-3" : "right-3",
        className,
      )}
      {...(props as ViewProps)}
    >
      {textChildren(children)}
    </View>
  );
}

export { Bubble, BubbleContent, BubbleGroup, BubbleReactions };
