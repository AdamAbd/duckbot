import { useIsMobile } from "../../hooks/use-mobile";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "../ui/drawer";
import type { DetailDialogProps } from "./detail-dialog.types";

export function DetailDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  primaryAction,
  secondaryAction,
}: DetailDialogProps) {
  // Without a description, tell Radix that this is deliberate.
  const describedBy = description ? {} : { "aria-describedby": undefined };
  if (useIsMobile())
    return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent {...describedBy}>
          <DrawerHeader className="group-data-[vaul-drawer-direction=bottom]/drawer-content:text-left">
            <DrawerTitle>{title}</DrawerTitle>
            {description ? <DrawerDescription>{description}</DrawerDescription> : null}
          </DrawerHeader>
          <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-4">{children}</div>
          <DrawerFooter>
            {primaryAction}
            {secondaryAction}
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent {...describedBy}>
        <DialogHeader className="pr-8">
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        {children}
        {primaryAction || secondaryAction ? (
          <DialogFooter>
            {secondaryAction}
            {primaryAction}
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
