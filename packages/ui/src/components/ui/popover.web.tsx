import * as React from "react";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { COLLISION, type Root, type Styled } from "../../lib/base-ui";
import { cn } from "../../lib/cn";
import { useLayerContainer } from "../../lib/layers";

/** A Settings picker must stay inside the page that opens it. */
export const PopoverBoundary = React.createContext<HTMLElement | null>(null);

/** Base UI takes the anchor in the content, not as a part. */
const AnchorContext = React.createContext<{
  anchor: Element | null;
  setAnchor: (anchor: Element | null) => void;
} | null>(null);

function Popover({ ...props }: Root<PopoverPrimitive.Root.Props>) {
  const [anchor, setAnchor] = React.useState<Element | null>(null);
  const value = React.useMemo(() => ({ anchor, setAnchor }), [anchor]);
  return (
    <AnchorContext value={value}>
      <PopoverPrimitive.Root {...props} />
    </AnchorContext>
  );
}

function PopoverTrigger({ ...props }: PopoverPrimitive.Trigger.Props) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

function PopoverContent({
  className,
  side = "bottom",
  align = "center",
  sideOffset = 4,
  alignOffset = 0,
  collisionPadding,
  ...props
}: Styled<PopoverPrimitive.Popup.Props> &
  Pick<PopoverPrimitive.Positioner.Props, "side" | "align" | "sideOffset" | "alignOffset" | "collisionPadding">) {
  const boundary = React.use(PopoverBoundary);
  const anchor = React.use(AnchorContext)?.anchor ?? undefined;
  return (
    <PopoverPrimitive.Portal container={useLayerContainer()}>
      <PopoverPrimitive.Positioner
        anchor={anchor}
        side={side}
        align={align}
        sideOffset={sideOffset}
        alignOffset={alignOffset}
        collisionBoundary={boundary ?? undefined}
        collisionPadding={collisionPadding ?? (boundary ? 8 : 0)}
        collisionAvoidance={COLLISION}
        className="isolate z-50"
      >
        <PopoverPrimitive.Popup
          data-slot="popover-content"
          className={cn(
            "flex w-72 origin-(--transform-origin) flex-col gap-2.5 rounded-surface bg-popover p-2.5 text-sm text-popover-foreground shadow-solid-menu ring-1 ring-border outline-hidden duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
            className,
          )}
          {...props}
        />
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  );
}

function PopoverAnchor({ ...props }: React.ComponentProps<"div">) {
  return <div ref={React.use(AnchorContext)?.setAnchor} data-slot="popover-anchor" {...props} />;
}

function PopoverHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="popover-header" className={cn("flex flex-col gap-0.5 text-sm", className)} {...props} />;
}

function PopoverTitle({ className, ...props }: React.ComponentProps<"h2">) {
  return <div data-slot="popover-title" className={cn("font-medium", className)} {...props} />;
}

function PopoverDescription({ className, ...props }: React.ComponentProps<"p">) {
  return <p data-slot="popover-description" className={cn("text-muted-foreground", className)} {...props} />;
}

export { Popover, PopoverAnchor, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger };
