import { cva } from "class-variance-authority";
import * as React from "react";
import { Pressable } from "react-native";
import { TextClassContext, call, cn, textChildren, type BoxProps } from "../../lib/rn";

const toggleVariants = cva("flex-row items-center justify-center gap-1 rounded-control", {
  variants: {
    variant: { default: "bg-transparent", outline: "border border-input bg-transparent" },
    size: { default: "h-8 min-w-8 px-2.5", sm: "h-7 min-w-7 px-2.5", lg: "h-9 min-w-9 px-2.5" },
  },
  defaultVariants: { variant: "default", size: "default" },
});

type ToggleProps = BoxProps & {
  pressed?: boolean;
  defaultPressed?: boolean;
  onPressedChange?: unknown;
  variant?: "default" | "outline";
  size?: "default" | "sm" | "lg";
  disabled?: boolean;
};

function Toggle({
  className,
  children,
  pressed,
  defaultPressed,
  onPressedChange,
  variant,
  size,
  disabled,
}: ToggleProps) {
  const [inner, setInner] = React.useState(Boolean(defaultPressed));
  const on = typeof pressed === "boolean" ? pressed : inner;
  return (
    <TextClassContext.Provider value="text-sm font-medium">
      <Pressable
        aria-pressed={on}
        disabled={Boolean(disabled)}
        onPress={() => {
          setInner(!on);
          call(onPressedChange, !on);
        }}
        className={cn(
          toggleVariants({ variant, size }),
          on && "bg-muted",
          Boolean(disabled) && "opacity-50",
          className,
        )}
      >
        {textChildren(children)}
      </Pressable>
    </TextClassContext.Provider>
  );
}

export { Toggle, toggleVariants };
