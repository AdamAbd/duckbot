import { useContext, useRef } from "react";
import { View } from "react-native";
import { ModalContext, ModalRoot, ModalSurface, ModalToggle, type ModalRootProps } from "../../lib/rn-modal";
import { createBox, createText, textChildren, type BoxProps } from "../../lib/rn";

/** Bottom drawer (vaul on web): grabber, rounded top, slides up. */
function Drawer(props: ModalRootProps) {
  return <ModalRoot {...props} />;
}
function DrawerTrigger({ children }: BoxProps) {
  return <ModalToggle to>{children}</ModalToggle>;
}
function DrawerClose({ children }: BoxProps) {
  return <ModalToggle to={false}>{children}</ModalToggle>;
}
function DrawerPortal({ children }: BoxProps) {
  return <>{children}</>;
}
function DrawerOverlay() {
  return null;
}
function DrawerContent({ className, children, dismissable = true }: BoxProps & { dismissable?: boolean }) {
  const { setOpen } = useContext(ModalContext);
  // Keep the gesture on the handle so that it cannot intercept a scroll in the body.
  const start = useRef({ x: 0, y: 0 });
  return (
    <ModalSurface placement="bottom" dismissable={dismissable} className={className}>
      <View
        className="-mb-3 h-6 shrink-0 items-center pt-2"
        onStartShouldSetResponder={() => dismissable}
        onResponderGrant={({ nativeEvent }) => {
          start.current = { x: nativeEvent.pageX, y: nativeEvent.pageY };
        }}
        onResponderRelease={({ nativeEvent }) => {
          const dy = nativeEvent.pageY - start.current.y;
          const dx = nativeEvent.pageX - start.current.x;
          if (dismissable && dy >= 48 && dy > Math.abs(dx)) setOpen(false);
        }}
      >
        <View className="h-1 w-9 rounded-full bg-border" />
      </View>
      {textChildren(children)}
    </ModalSurface>
  );
}
// Bottom drawer header is centred (web: `group-data-[vaul-drawer-direction=bottom]:text-center`).
const DrawerHeader = createBox("items-center gap-0.5 p-4", "text-center");
const DrawerFooter = createBox("mt-auto gap-2 px-4 pt-4 pb-4");
const Title = createText("text-base font-medium");
function DrawerTitle(props: BoxProps) {
  return <Title role="heading" {...props} />;
}
const DrawerDescription = createText("text-sm text-muted-foreground");

export {
  Drawer,
  DrawerPortal,
  DrawerOverlay,
  DrawerTrigger,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerFooter,
  DrawerTitle,
  DrawerDescription,
};
