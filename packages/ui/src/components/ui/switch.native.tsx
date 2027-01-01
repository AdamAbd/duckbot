import * as SwitchPrimitives from "@rn-primitives/switch";
import { useState } from "react";
import { call, cn } from "../../lib/rn";
import type { SwitchProps } from "./switch.types";

/** Controlled (`checked` + `onCheckedChange`) or uncontrolled (`defaultChecked`), like the web component. */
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
      hitSlop={sm ? 17 : 12}
      className={cn(
        "shrink-0 flex-row items-center rounded-full border active:opacity-80",
        sm ? "h-3.5 w-6" : "h-6 w-10 px-px",
        on ? "justify-end border-primary bg-primary" : "justify-start border-input bg-input-fill",
        Boolean(disabled) && "opacity-50",
        className,
      )}
    >
      <SwitchPrimitives.Thumb
        className={cn(
          "rounded-full shadow-solid-thumb",
          on ? "bg-switch-thumb" : "bg-switch-thumb dark:bg-foreground",
          sm ? "size-3" : "size-5",
        )}
      />
    </SwitchPrimitives.Root>
  );
}

export { Switch };
