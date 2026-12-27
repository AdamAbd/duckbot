import { X } from "lucide-react-native";
import { View } from "react-native";
import { ModalRoot, ModalSurface, ModalToggle, type ModalRootProps } from "../../lib/rn-modal";
import { cn, createBox, createText, textChildren, type BoxProps } from "../../lib/rn";
import { Button } from "./button.native";

function Dialog(props: ModalRootProps) {
  return <ModalRoot {...props} />;
}
function DialogTrigger({ children }: BoxProps) {
  return <ModalToggle to>{children}</ModalToggle>;
}
function DialogClose({ children }: BoxProps) {
  return <ModalToggle to={false}>{children}</ModalToggle>;
}
/** Portals are implicit on native (the Modal window). */
function DialogPortal({ children }: BoxProps) {
  return <>{children}</>;
}
function DialogOverlay() {
  return null;
}

function DialogContent({ className, children, showCloseButton = true }: BoxProps & { showCloseButton?: boolean }) {
  return (
    <ModalSurface placement="center" className={className}>
      {textChildren(children)}
      {showCloseButton ? (
        <View className="absolute right-4.5 top-5.5">
          <DialogClose>
            <Button variant="ghost" size="icon-sm" aria-label="Close">
              <X />
            </Button>
          </DialogClose>
        </View>
      ) : null}
    </ModalSurface>
  );
}

const DialogHeader = createBox("gap-1 pr-8");
function DialogFooter({ className, children, showCloseButton = false }: BoxProps & { showCloseButton?: boolean }) {
  return (
    <View className={cn("flex-row gap-2", className)}>
      {showCloseButton ? (
        <DialogClose>
          <Button variant="outline" size="action" className="flex-1">
            Close
          </Button>
        </DialogClose>
      ) : null}
      {textChildren(children)}
    </View>
  );
}
const DialogTitle = createText("text-base font-medium");
const DialogDescription = createText("text-sm text-muted-foreground");

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
