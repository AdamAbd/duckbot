import type { Styled } from "../../lib/base-ui";
import { cn } from "../../lib/cn";
import { Separator as SeparatorPrimitive } from "@base-ui/react/separator";

function Separator({
  className,
  orientation = "horizontal",
  decorative = true,
  ...props
}: Styled<SeparatorPrimitive.Props> & {
  /** Only for the eye: a screen reader does not find it. */
  decorative?: boolean;
}) {
  return (
    <SeparatorPrimitive
      data-slot="separator"
      {...(decorative ? { role: "none", "aria-orientation": undefined } : {})}
      orientation={orientation}
      className={cn(
        "shrink-0 bg-border data-horizontal:h-px data-horizontal:w-full data-vertical:w-px data-vertical:self-stretch",
        className,
      )}
      {...props}
    />
  );
}

export { Separator };
