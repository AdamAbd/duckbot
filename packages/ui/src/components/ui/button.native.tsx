import { cva } from "class-variance-authority";
import { LucideProvider } from "lucide-react-native";
import { Pressable, type PressableProps } from "react-native";
import { COLOR, TextClassContext, cn, pressHandler, textChildren } from "../../lib/rn";
import type { ButtonProps, ButtonSize, ButtonVariant } from "./button.types";

const buttonVariants = cva("shrink-0 flex-row items-center justify-center rounded-control border border-transparent", {
  variants: {
    variant: {
      default: "bg-primary active:opacity-80",
      outline: "border-border bg-background active:bg-muted",
      secondary: "bg-secondary active:bg-accent",
      ghost: "active:bg-muted",
      destructive: "bg-alpha-destructive-10 active:bg-alpha-destructive-20",
      link: "",
    },
    size: {
      default: "h-8 gap-1.5 px-2.5",
      xs: "h-6 gap-1 px-2",
      sm: "h-7 gap-1 px-2.5",
      lg: "h-9 gap-1.5 px-2.5",
      icon: "size-8",
      "icon-xs": "size-6",
      "icon-sm": "size-7",
      "icon-lg": "size-9",
    },
  },
  defaultVariants: { variant: "default", size: "default" },
});

const buttonTextVariants = cva("text-sm font-medium", {
  variants: {
    variant: {
      default: "text-primary-foreground",
      outline: "text-foreground",
      secondary: "text-secondary-foreground",
      ghost: "text-foreground",
      destructive: "text-destructive",
      link: "text-primary underline",
    },
  },
  defaultVariants: { variant: "default" },
});

const ICON_COLOR: Record<ButtonVariant, string> = {
  default: COLOR.primaryForeground,
  outline: COLOR.foreground,
  secondary: COLOR.secondaryForeground,
  ghost: COLOR.foreground,
  destructive: COLOR.destructive,
  link: COLOR.primary,
};
const ICON_SIZE: Partial<Record<ButtonSize, number>> = { xs: 12, "icon-xs": 12, sm: 14, "icon-sm": 14 };

/** Same variants and sizes as web. Accepts `onClick` (shared screens) and `onPress`. */
function Button({
  className,
  variant = "default",
  size = "default",
  children,
  disabled,
  onClick,
  onPress,
  ...props
}: ButtonProps) {
  const label = typeof props["aria-label"] === "string" ? (props["aria-label"] as string) : undefined;
  return (
    <TextClassContext.Provider value={buttonTextVariants({ variant })}>
      <LucideProvider size={ICON_SIZE[size] ?? 16} color={ICON_COLOR[variant]} strokeWidth={2}>
        <Pressable
          role="button"
          accessibilityLabel={label}
          disabled={disabled}
          onPress={pressHandler({ onClick, onPress })}
          className={cn(buttonVariants({ variant, size }), disabled && "opacity-50", className)}
          {...(props as PressableProps)}
        >
          {textChildren(children)}
        </Pressable>
      </LucideProvider>
    </TextClassContext.Provider>
  );
}

export { Button, buttonTextVariants, buttonVariants };
