import {
  AnchorContent,
  AnchorRoot,
  AnchorTrigger,
  type AnchorContentProps,
  type AnchorRootProps,
} from "../../lib/rn-popover";
import { cn, textChildren, type BoxProps } from "../../lib/rn";

/** No hover on touch: a long press shows the tooltip; a tap goes to the child. */
function TooltipProvider({ children }: BoxProps) {
  return <>{children}</>;
}
function Tooltip(props: AnchorRootProps) {
  return <AnchorRoot {...props} />;
}
function TooltipTrigger({ children, className }: BoxProps) {
  return (
    <AnchorTrigger mode="long-press" className={className}>
      {children}
    </AnchorTrigger>
  );
}
function TooltipContent({ className, children, side = "top", ...props }: AnchorContentProps) {
  return (
    <AnchorContent
      side={side}
      {...props}
      className={cn("rounded-control border-0 bg-foreground px-3 py-1.5", className)}
    >
      {textChildren(children, "text-xs text-background")}
    </AnchorContent>
  );
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger };
