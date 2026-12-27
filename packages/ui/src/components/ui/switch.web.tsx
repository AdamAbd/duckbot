import type { Styled } from "../../lib/base-ui";
import { cn } from "../../lib/cn";
import { useFormValue } from "../../lib/form-reset";
import { Switch as SwitchPrimitive } from "@base-ui/react/switch";

function Switch({
  className,
  size = "default",
  checked,
  defaultChecked = false,
  onCheckedChange,
  ...props
}: Omit<Styled<SwitchPrimitive.Root.Props>, "onCheckedChange" | "inputRef"> & {
  onCheckedChange?: ((checked: boolean) => void) | undefined;
  size?: "sm" | "default";
}) {
  const { current, change, ref } = useFormValue(checked, defaultChecked, onCheckedChange);
  return (
    <SwitchPrimitive.Root
      nativeButton
      render={<button type="button" />}
      checked={current}
      onCheckedChange={(next) => change(next)}
      inputRef={ref}
      data-slot="switch"
      data-size={size}
      className={cn(
        "peer group/switch focus-line relative inline-flex shrink-0 items-center rounded-full border border-transparent transition-all outline-none group-has-[:focus-visible]/field-label:border-transparent group-has-[:focus-visible]/field-label:ring-0 after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-[size=default]:h-[18.4px] data-[size=default]:w-[32px] data-[size=sm]:h-[14px] data-[size=sm]:w-[24px] dark:aria-invalid:ring-destructive/40 enabled:active:opacity-80 data-checked:bg-primary data-checked:shadow-solid-switch-on enabled:data-checked:hover:bg-primary/85 data-unchecked:bg-input-fill data-unchecked:not-focus-visible:not-aria-invalid:border-input data-unchecked:shadow-solid-switch-off enabled:data-unchecked:hover:bg-accent data-disabled:cursor-not-allowed data-disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block rounded-full bg-switch-thumb shadow-solid-thumb ring-0 transition-transform group-data-[size=default]/switch:size-4 group-data-[size=sm]/switch:size-3 group-data-[size=default]/switch:data-checked:translate-x-[calc(100%-2px)] group-data-[size=sm]/switch:data-checked:translate-x-[calc(100%-2px)] group-data-[size=default]/switch:data-unchecked:translate-x-0 group-data-[size=sm]/switch:data-unchecked:translate-x-0 dark:data-unchecked:bg-foreground"
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
