import { X } from "lucide-react-native";
import { View } from "react-native";
import { ModalRoot, ModalSurface, ModalToggle, type ModalRootProps } from "../../lib/rn-modal";
import { createBox, createText, textChildren, type BoxProps } from "../../lib/rn";
import { Button } from "./button.native";

function Sheet(props: ModalRootProps) {
  return <ModalRoot {...props} />;
}
function SheetTrigger({ children }: BoxProps) {
  return <ModalToggle to>{children}</ModalToggle>;
}
function SheetClose({ children }: BoxProps) {
  return <ModalToggle to={false}>{children}</ModalToggle>;
}

/** `side="bottom"` is the mobile default look (rounded top, a grabber, no ×); left/right are full height. */
function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = side !== "bottom",
}: BoxProps & { side?: "top" | "right" | "bottom" | "left"; showCloseButton?: boolean }) {
  return (
    <ModalSurface placement={side as "top" | "right" | "bottom" | "left"} className={className}>
      {side === "bottom" ? <View className="mx-auto mt-2 h-1 w-9 rounded-full bg-border" /> : null}
      {textChildren(children)}
      {showCloseButton ? (
        <View className="absolute right-3 top-3">
          <SheetClose>
            <Button variant="ghost" size="icon-sm" aria-label="Close">
              <X />
            </Button>
          </SheetClose>
        </View>
      ) : null}
    </ModalSurface>
  );
}
const SheetHeader = createBox("gap-0.5 p-4");
const SheetFooter = createBox("mt-auto gap-2 p-4");
const SheetTitle = createText("text-base font-medium");
const SheetDescription = createText("text-sm text-muted-foreground");

export { Sheet, SheetTrigger, SheetClose, SheetContent, SheetHeader, SheetFooter, SheetTitle, SheetDescription };
