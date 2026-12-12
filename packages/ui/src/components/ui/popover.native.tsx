import { View } from "react-native";
import {
  AnchorContent,
  AnchorRoot,
  AnchorTrigger,
  type AnchorContentProps,
  type AnchorRootProps,
} from "../../lib/rn-popover";
import { TextClassContext, cn, createBox, createText, textChildren, type BoxProps } from "../../lib/rn";

function Popover(props: AnchorRootProps) {
  return <AnchorRoot {...props} />;
}
function PopoverTrigger({ children, className }: BoxProps) {
  return <AnchorTrigger className={className}>{children}</AnchorTrigger>;
}
/** Native popovers anchor to their trigger; a separate anchor is not needed. */
function PopoverAnchor({ children }: BoxProps) {
  return <View>{children}</View>;
}
/** 288 wide (size/popover), surface radius, 16 padding. */
function PopoverContent({ className, children, ...props }: AnchorContentProps) {
  return (
    <AnchorContent {...props} className={cn("w-popover gap-4 p-4", className)}>
      <TextClassContext.Provider value="text-popover-foreground">{textChildren(children)}</TextClassContext.Provider>
    </AnchorContent>
  );
}
const PopoverHeader = createBox("gap-0.5");
const PopoverTitle = createText("font-medium");
const PopoverDescription = createText("text-muted-foreground");

export { Popover, PopoverAnchor, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger };
