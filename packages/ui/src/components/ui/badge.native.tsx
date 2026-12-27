import { cva } from "class-variance-authority";
import { View, type ViewProps } from "react-native";
import { TextClassContext, cn, textChildren } from "../../lib/rn";
import type { BadgeProps } from "./badge.types";

const badgeVariants = cva(
  "h-5 shrink-0 flex-row items-center justify-center gap-1 self-start overflow-hidden rounded-control border border-transparent px-1.5",
  {
    variants: {
      variant: {
        default: "bg-count",
        secondary: "bg-secondary",
        destructive: "bg-alpha-destructive-10",
        outline: "border-border",
        ghost: "",
        link: "",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

const badgeTextVariants = cva("text-xs font-medium", {
  variants: {
    variant: {
      default: "text-count-foreground",
      secondary: "text-secondary-foreground",
      destructive: "text-destructive",
      outline: "text-foreground",
      ghost: "text-foreground",
      link: "text-primary underline",
    },
  },
  defaultVariants: { variant: "default" },
});

/** 12 px text: the only place for 12 (calm UI rule). */
function Badge({ className, variant = "default", children, ...props }: BadgeProps) {
  return (
    <TextClassContext.Provider value={badgeTextVariants({ variant })}>
      <View className={cn(badgeVariants({ variant }), className)} {...(props as ViewProps)}>
        {textChildren(children)}
      </View>
    </TextClassContext.Provider>
  );
}

export { Badge, badgeVariants };
