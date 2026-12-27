import * as CheckboxPrimitive from "@rn-primitives/checkbox";
import { Check } from "lucide-react-native";
import { useState } from "react";
import { COLOR, call, cn } from "../../lib/rn";
import type { CheckboxProps } from "./checkbox.types";

function Checkbox({ className, checked, defaultChecked, onCheckedChange, disabled, ...props }: CheckboxProps) {
  const [inner, setInner] = useState(defaultChecked === true);
  const on = typeof checked === "boolean" ? checked : inner;
  return (
    <CheckboxPrimitive.Root
      checked={on}
      disabled={Boolean(disabled)}
      accessibilityLabel={typeof props["aria-label"] === "string" ? (props["aria-label"] as string) : undefined}
      onCheckedChange={(next) => {
        setInner(next);
        call(onCheckedChange, next);
      }}
      hitSlop={16}
      className={cn(
        "size-4 shrink-0 items-center justify-center overflow-hidden rounded-[4px] border border-input bg-raised active:bg-accent",
        on && "border-primary bg-primary active:opacity-80",
        (props["aria-invalid"] === true || props["aria-invalid"] === "true") && !on && "border-destructive",
        Boolean(disabled) && "opacity-50",
        className,
      )}
    >
      <CheckboxPrimitive.Indicator className="size-full items-center justify-center bg-primary">
        <Check size={12} strokeWidth={3} color={COLOR.primaryForeground} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };
