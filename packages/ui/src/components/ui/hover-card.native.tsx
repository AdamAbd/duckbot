import {
  AnchorContent,
  AnchorRoot,
  AnchorTrigger,
  type AnchorContentProps,
  type AnchorRootProps,
} from "../../lib/rn-popover";
import { cn, textChildren, type BoxProps } from "../../lib/rn";

/** Hover becomes a long press on touch screens. */
function HoverCard(props: AnchorRootProps) {
  return <AnchorRoot {...props} />;
}
function HoverCardTrigger({ children, className }: BoxProps) {
  return (
    <AnchorTrigger mode="long-press" className={className}>
      {children}
    </AnchorTrigger>
  );
}
function HoverCardContent({ className, children, ...props }: AnchorContentProps) {
  return (
    <AnchorContent {...props} className={cn("w-64 gap-2 p-4", className)}>
      {textChildren(children)}
    </AnchorContent>
  );
}

export { HoverCard, HoverCardTrigger, HoverCardContent };
