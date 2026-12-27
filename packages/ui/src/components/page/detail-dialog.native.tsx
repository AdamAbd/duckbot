import { View } from "react-native";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "../ui/drawer.native";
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
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
        <DrawerHeader className="items-start">
          <DrawerTitle className="text-left">{title}</DrawerTitle>
          {description ? <DrawerDescription className="text-left">{description}</DrawerDescription> : null}
        </DrawerHeader>
        <View className="gap-4 px-4">{children}</View>
        <DrawerFooter>
          {primaryAction}
          {secondaryAction}
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
