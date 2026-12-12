import * as SwitchPrimitives from "@rn-primitives/switch";
import { useState } from "react";
import { call, cn } from "../../lib/rn";
import type { SwitchProps } from "./switch.types";

/** Controlled (`checked` + `onCheckedChange`) or uncontrolled (`defaultChecked`), like Radix on web. */
function Switch({
  className,
  checked,
  defaultChecked,
  onCheckedChange,
  disabled,
  size = "default",
  ...props
}: SwitchProps) {
  const [inner, setInner] = useState(Boolean(defaultChecked));
  const on = typeof checked === "boolean" ? checked : inner;
  const sm = size === "sm";
  return (
    <SwitchPrimitives.Root
      checked={on}
      disabled={Boolean(disabled)}
      accessibilityLabel={typeof props["aria-label"] === "string" ? (props["aria-label"] as string) : undefined}
      onCheckedChange={(next) => {
        setInner(next);
        call(onCheckedChange, next);
      }}
      hitSlop={12}
      className={cn(
        "shrink-0 flex-row items-center rounded-full border border-transparent px-px",
        sm ? "h-3.5 w-6" : "h-[18.4px] w-8",
        on ? "bg-primary" : "bg-input",
        Boolean(disabled) && "opacity-50",
        className,
      )}
    >
      <SwitchPrimitives.Thumb
        className={cn(
          "rounded-full bg-background",
          sm ? "size-3" : "size-4",
          on ? (sm ? "translate-x-2.5" : "translate-x-3.5") : "translate-x-0",
        )}
      />
    </SwitchPrimitives.Root>
  );
}

export { Switch };
