import * as React from "react";
import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip";
import { COLLISION, type Root, type Styled } from "../../lib/base-ui";
import { cn } from "../../lib/cn";
import { useLayerContainer } from "../../lib/layers";

/** The arrow fills the first 10 px between the control and the text. */
const ARROW = 10;

/** Base UI does not connect the text to its control, so a screen reader does not say it. */
const DescriptionContext = React.createContext<string | undefined>(undefined);

function TooltipProvider({
  delayDuration = 0,
  ...props
}: Omit<TooltipPrimitive.Provider.Props, "delay"> & { delayDuration?: number }) {
  return <TooltipPrimitive.Provider delay={delayDuration} {...props} />;
}

function Tooltip({ ...props }: Root<TooltipPrimitive.Root.Props>) {
  return (
    <DescriptionContext value={React.useId()}>
      <TooltipPrimitive.Root {...props} />
    </DescriptionContext>
  );
}

function TooltipTrigger({ ...props }: TooltipPrimitive.Trigger.Props) {
  return (
    <TooltipPrimitive.Trigger data-slot="tooltip-trigger" aria-describedby={React.use(DescriptionContext)} {...props} />
  );
}

function TooltipContent({
  className,
  side = "top",
  align = "center",
  sideOffset = 0,
  alignOffset = 0,
  children,
  ...props
}: Styled<TooltipPrimitive.Popup.Props> &
  Pick<TooltipPrimitive.Positioner.Props, "side" | "align" | "alignOffset"> & { sideOffset?: number }) {
  return (
    <TooltipPrimitive.Portal container={useLayerContainer()}>
      <TooltipPrimitive.Positioner
        side={side}
        align={align}
        sideOffset={sideOffset + ARROW}
        alignOffset={alignOffset}
        collisionPadding={0}
        collisionAvoidance={COLLISION}
        className="isolate z-50"
      >
        <TooltipPrimitive.Popup
          id={React.use(DescriptionContext)}
          role="tooltip"
          data-slot="tooltip-content"
          className={cn(
            "inline-flex w-fit max-w-xs origin-(--transform-origin) items-center gap-1.5 rounded-control bg-foreground px-3 py-1.5 text-xs text-background shadow-solid-menu has-data-[slot=kbd]:pr-1.5 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 **:data-[slot=kbd]:relative **:data-[slot=kbd]:isolate **:data-[slot=kbd]:z-50 **:data-[slot=kbd]:rounded-surface data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
            className,
          )}
          {...props}
        >
          {children}
          <TooltipPrimitive.Arrow className="z-50 size-2.5 rotate-45 rounded-[2px] bg-foreground data-[side=bottom]:-top-[3px] data-[side=left]:-right-[3px] data-[side=right]:-left-[3px] data-[side=top]:-bottom-[3px]" />
        </TooltipPrimitive.Popup>
      </TooltipPrimitive.Positioner>
    </TooltipPrimitive.Portal>
  );
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger };
