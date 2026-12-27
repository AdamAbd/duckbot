import type { Styled } from "../../lib/base-ui";
import { cn } from "../../lib/cn";
import { useFormValue } from "../../lib/form-reset";
import { RADIO_KEYS, focusChecked, moveFocus } from "../../lib/roving-focus";
import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";

function RadioGroup({
  className,
  value,
  defaultValue = "",
  onValueChange,
  onKeyDown,
  onFocus,
  ...props
}: Omit<Styled<RadioGroupPrimitive.Props<string>>, "onValueChange" | "ref"> & {
  onValueChange?: ((value: string) => void) | undefined;
}) {
  const { current, change, ref } = useFormValue(value, defaultValue, onValueChange);
  return (
    <RadioGroupPrimitive
      ref={ref}
      data-slot="radio-group"
      value={current}
      onValueChange={(next) => change(next)}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        moveFocus(event, RADIO_KEYS);
      }}
      onFocus={(event) => {
        onFocus?.(event);
        focusChecked(event);
      }}
      className={cn("grid w-full gap-2", className)}
      {...props}
    />
  );
}

function RadioGroupItem({ className, ...props }: Styled<RadioPrimitive.Root.Props<string>>) {
  return (
    <RadioPrimitive.Root
      nativeButton
      render={<button type="button" />}
      data-slot="radio-group-item"
      className={cn(
        "group/radio-group-item peer focus-line relative flex aspect-square size-4 shrink-0 rounded-full border border-input bg-raised shadow-solid-inset outline-none group-has-[:focus-visible]/field-label:ring-0 group-has-[:focus-visible]/field-label:not-data-checked:border-input after:absolute after:-inset-x-3 after:-inset-y-2 enabled:not-aria-invalid:not-focus-visible:hover:border-muted-foreground enabled:hover:bg-muted enabled:active:bg-accent focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 aria-invalid:aria-checked:border-primary dark:aria-invalid:ring-destructive/40 data-checked:border-primary-border data-checked:bg-primary data-checked:bg-linear-to-b data-checked:from-primary-top data-checked:to-primary data-checked:text-primary-foreground data-checked:shadow-solid-primary enabled:not-focus-visible:data-checked:hover:border-primary-border! enabled:data-checked:hover:from-primary-top/85 enabled:data-checked:hover:to-primary/85 enabled:data-checked:active:from-primary data-checked:focus-visible:border-ring group-has-[:focus-visible]/field-label:data-checked:border-primary",
        className,
      )}
      {...props}
    >
      <RadioPrimitive.Indicator data-slot="radio-group-indicator" className="flex size-4 items-center justify-center">
        <span className="absolute top-1/2 left-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary-foreground" />
      </RadioPrimitive.Indicator>
    </RadioPrimitive.Root>
  );
}

export { RadioGroup, RadioGroupItem };
