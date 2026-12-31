import * as RadioGroupPrimitive from "@rn-primitives/radio-group";
import { useState } from "react";
import { call, isInvalid, cn } from "../../lib/rn";
import type { RadioGroupItemProps, RadioGroupProps } from "./radio-group.types";

function RadioGroup({
  className,
  value,
  defaultValue,
  onValueChange,
  disabled,
  children,
  "aria-label": label,
}: RadioGroupProps) {
  const [inner, setInner] = useState(typeof defaultValue === "string" ? defaultValue : "");
  const current = typeof value === "string" ? value : inner;
  return (
    <RadioGroupPrimitive.Root
      accessibilityLabel={typeof label === "string" ? label : undefined}
      value={current}
      disabled={Boolean(disabled)}
      onValueChange={(next) => {
        setInner(next);
        call(onValueChange, next);
      }}
      className={cn("w-full gap-2", className)}
    >
      {children}
    </RadioGroupPrimitive.Root>
  );
}

function RadioGroupItem({ className, value, disabled, ...props }: RadioGroupItemProps) {
  return (
    <RadioGroupPrimitive.Item
      value={String(value)}
      disabled={Boolean(disabled)}
      hitSlop={16}
      accessibilityLabel={typeof props["aria-label"] === "string" ? (props["aria-label"] as string) : undefined}
      className={cn(
        "aspect-square size-4 shrink-0 items-center justify-center rounded-full border border-input bg-raised active:bg-accent",
        isInvalid(props) && "border-destructive",
        Boolean(disabled) && "opacity-50",
        className,
      )}
    >
      <RadioGroupPrimitive.Indicator className="size-4 items-center justify-center rounded-full bg-primary">
        <RadioGroupPrimitive.Indicator className="size-2 rounded-full bg-primary-foreground" />
      </RadioGroupPrimitive.Indicator>
    </RadioGroupPrimitive.Item>
  );
}

export { RadioGroup, RadioGroupItem };
