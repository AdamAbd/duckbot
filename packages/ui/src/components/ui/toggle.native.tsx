import { cva } from "class-variance-authority";
import * as React from "react";
import { Pressable } from "react-native";
import { TextClassContext, call, cn, textChildren, type BoxProps } from "../../lib/rn";

const toggleVariants = cva("flex-row items-center justify-center gap-1 rounded-control active:bg-accent", {
  variants: {
    variant: {
      default: "bg-transparent",
      outline: "border border-input bg-transparent",
      track: "border border-transparent",
    },
    size: { default: "h-8 min-w-8 px-2.5", sm: "h-7 min-w-7 px-2.5", lg: "h-9 min-w-9 px-2.5" },
  },
  defaultVariants: { variant: "default", size: "default" },
});

/** 48 dp high. A toggle in a group keeps its width, so it does not take a touch from its neighbor. */
const TOGGLE_SLOP = { sm: 10, default: 8, lg: 6 };

type ToggleProps = BoxProps & {
  "aria-label"?: string;
  pressed?: boolean;
  defaultPressed?: boolean;
  onPressedChange?: unknown;
  variant?: "default" | "outline" | "track";
  size?: "default" | "sm" | "lg";
  disabled?: boolean;
};

function Toggle({
  className,
  children,
  "aria-label": label,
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
        role="button"
        aria-label={label}
        aria-selected={on}
        disabled={Boolean(disabled)}
        hitSlop={TOGGLE_SLOP[size ?? "default"]}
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

export { TOGGLE_SLOP, Toggle, toggleVariants };
