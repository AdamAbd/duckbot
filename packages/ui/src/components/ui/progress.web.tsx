import type { Styled } from "../../lib/base-ui";
import { cn } from "../../lib/cn";
import { Progress as ProgressPrimitive } from "@base-ui/react/progress";

function Progress({
  className,
  value = null,
  ...props
}: Omit<Styled<ProgressPrimitive.Root.Props>, "value"> & { value?: number | null | undefined }) {
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      value={value}
      className={cn("relative flex h-1 w-full items-center overflow-x-hidden rounded-full bg-muted", className)}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className="size-full flex-1 bg-primary transition-all"
        style={{ width: "100%", height: "100%", transform: `translateX(-${100 - (value || 0)}%)` }}
      />
    </ProgressPrimitive.Root>
  );
}

export { Progress };
