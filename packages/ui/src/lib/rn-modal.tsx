/**
 * Native overlay base for Dialog, AlertDialog, Sheet and Drawer: an RN `Modal` (Android back
 * button closes it), controlled (`open` + `onOpenChange`) or uncontrolled like the web component.
 */
import * as React from "react";
import { KeyboardAvoidingView, Modal, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { call, cn, type BoxProps } from "./rn";

interface ModalState {
  open: boolean;
  setOpen: (open: boolean) => void;
}

export const ModalContext = React.createContext<ModalState>({ open: false, setOpen: () => {} });

export interface ModalRootProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: React.ReactNode;
  [prop: string]: unknown;
}

export function ModalRoot({ open, defaultOpen, onOpenChange, children }: ModalRootProps) {
  const [inner, setInner] = React.useState(Boolean(defaultOpen));
  const current = typeof open === "boolean" ? open : inner;
  const value = React.useMemo<ModalState>(
    () => ({
      open: current,
      setOpen: (next) => {
        setInner(next);
        call(onOpenChange, next);
      },
    }),
    [current, onOpenChange],
  );
  return <ModalContext.Provider value={value}>{children}</ModalContext.Provider>;
}

/** Adds an `onPress` that sets the modal state to `to` on the single child (Button) or wraps it. */
export function ModalToggle({ to, children, asChild: _asChild }: BoxProps & { to: boolean }) {
  const { setOpen } = React.useContext(ModalContext);
  const onPress = () => setOpen(to);
  if (React.isValidElement<{ onPress?: unknown }>(children) && children.type !== View) {
    const own = children.props.onPress;
    return React.cloneElement(children, {
      onPress: (...args: unknown[]) => {
        call(own, ...args);
        onPress();
      },
    });
  }
  return <Pressable onPress={onPress}>{children}</Pressable>;
}

export type ModalPlacement = "center" | "bottom" | "top" | "left" | "right";

/** The modal window: dim overlay (tap closes) + positioned content. */
export function ModalSurface({
  placement,
  className,
  children,
  dismissable = true,
}: BoxProps & { placement: ModalPlacement; dismissable?: boolean }) {
  const { open, setOpen } = React.useContext(ModalContext);
  const insets = useSafeAreaInsets();
  const close = () => {
    if (dismissable) setOpen(false);
  };
  const center = placement === "center";
  return (
    <Modal
      visible={open}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType={center ? "fade" : "slide"}
      // Back = Escape: Radix closes even an AlertDialog on Escape; only the outside tap is blocked.
      onRequestClose={() => setOpen(false)}
    >
      {/* Edge to edge: nothing resizes for the keyboard, so the sheet pads itself above it. */}
      <KeyboardAvoidingView
        behavior="padding"
        className={cn(
          "flex-1 bg-alpha-black-10",
          center && "items-center justify-center p-4",
          placement === "bottom" && "justify-end",
          placement === "top" && "justify-start",
          placement === "left" && "flex-row justify-start",
          placement === "right" && "flex-row justify-end",
        )}
      >
        <Pressable
          role="button"
          disabled={!dismissable}
          accessibilityLabel="Close"
          accessible={false}
          focusable={false}
          importantForAccessibility="no"
          className="absolute inset-0"
          onPress={close}
        />
        <View
          className={cn(
            "bg-popover",
            center && "w-full max-w-[400px] gap-4 rounded-2xl border border-border p-6 shadow-solid-dialog",
            placement === "bottom" && "max-h-[92%] w-full rounded-t-4xl shadow-solid-drawer",
            placement === "top" && "w-full rounded-b-surface",
            (placement === "left" || placement === "right") && "h-full w-3/4 max-w-sm",
            className,
          )}
          style={
            placement === "bottom"
              ? { paddingBottom: insets.bottom }
              : placement === "left" || placement === "right"
                ? { paddingTop: insets.top, paddingBottom: insets.bottom }
                : placement === "top"
                  ? { paddingTop: insets.top }
                  : undefined
          }
        >
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function useModal() {
  return React.useContext(ModalContext);
}
