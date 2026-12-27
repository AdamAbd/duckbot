import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";
import type { Root, Styled } from "../../lib/base-ui";

type CollapsibleProps = Omit<Root<Styled<CollapsiblePrimitive.Root.Props>>, "onOpenChange"> & {
  onOpenChange?: ((open: boolean) => void) | undefined;
};

function Collapsible({ onOpenChange, ...props }: CollapsibleProps) {
  return <CollapsiblePrimitive.Root data-slot="collapsible" onOpenChange={(open) => onOpenChange?.(open)} {...props} />;
}

function CollapsibleTrigger({ ...props }: Styled<CollapsiblePrimitive.Trigger.Props>) {
  return <CollapsiblePrimitive.Trigger data-slot="collapsible-trigger" {...props} />;
}

function CollapsibleContent({ ...props }: Styled<CollapsiblePrimitive.Panel.Props>) {
  return <CollapsiblePrimitive.Panel data-slot="collapsible-content" {...props} />;
}

export { Collapsible, CollapsibleTrigger, CollapsibleContent };
