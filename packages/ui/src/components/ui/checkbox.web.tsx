import type { Styled } from "../../lib/base-ui";
import { cn } from "../../lib/cn";
import { useFormValue } from "../../lib/form-reset";
import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";
import { CheckIcon } from "lucide-react";

function Checkbox({
  className,
  checked,
  defaultChecked = false,
  onCheckedChange,
  onKeyDown,
  ...props
}: Omit<Styled<CheckboxPrimitive.Root.Props>, "onCheckedChange" | "inputRef"> & {
  onCheckedChange?: ((checked: boolean) => void) | undefined;
}) {
  const { current, change, ref } = useFormValue(checked, defaultChecked, onCheckedChange);
  return (
    <CheckboxPrimitive.Root
      nativeButton
      render={<button type="button" />}
      checked={current}
      onCheckedChange={(next) => change(next)}
      inputRef={ref}
      onKeyDown={(event) => {
        // Base UI submits the form. The Enter key did nothing here before.
        if (event.key === "Enter") event.preventDefault();
        onKeyDown?.(event);
      }}
      data-slot="checkbox"
      className={cn(
        "peer focus-line relative flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-input bg-raised shadow-solid-inset transition-colors outline-none group-has-disabled/field:opacity-50 group-has-[:focus-visible]/field-label:ring-0 group-has-[:focus-visible]/field-label:not-data-checked:border-input after:absolute after:-inset-x-3 after:-inset-y-2 enabled:not-aria-invalid:not-focus-visible:hover:border-muted-foreground enabled:hover:bg-muted enabled:active:bg-accent focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 aria-invalid:aria-checked:border-primary dark:aria-invalid:ring-destructive/40 data-checked:border-primary-border data-checked:bg-primary data-checked:bg-linear-to-b data-checked:from-primary-top data-checked:to-primary data-checked:text-primary-foreground data-checked:shadow-solid-primary enabled:not-focus-visible:data-checked:hover:border-primary-border! enabled:data-checked:hover:from-primary-top/85 enabled:data-checked:hover:to-primary/85 enabled:data-checked:active:from-primary data-checked:focus-visible:border-ring group-has-[:focus-visible]/field-label:data-checked:border-primary",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="grid place-content-center text-current transition-none [&>svg]:size-3.5"
      >
        <CheckIcon />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };
