import { useContext } from "react";
import { ModalContext, ModalRoot, ModalSurface, ModalToggle, type ModalRootProps } from "../../lib/rn-modal";
import { call, cn, createBox, createText, textChildren, type BoxProps } from "../../lib/rn";
import { Button } from "./button.native";
import type { ButtonProps } from "./button.types";

function AlertDialog(props: ModalRootProps) {
  return <ModalRoot {...props} />;
}
function AlertDialogTrigger({ children }: BoxProps) {
  return <ModalToggle to>{children}</ModalToggle>;
}
function AlertDialogPortal({ children }: BoxProps) {
  return <>{children}</>;
}
function AlertDialogOverlay() {
  return null;
}
/** No tap-outside dismiss: the User must pick an action (Radix AlertDialog behaviour). */
function AlertDialogContent({ className, children }: BoxProps & { size?: "default" | "sm" }) {
  return (
    <ModalSurface placement="center" dismissable={false} className={className}>
      {textChildren(children)}
    </ModalSurface>
  );
}
const AlertDialogHeader = createBox("gap-1.5");
const AlertDialogFooter = createBox("flex-row gap-2");
const AlertDialogTitle = createText("text-base font-medium");
const AlertDialogDescription = createText("text-sm text-muted-foreground");
const AlertDialogMedia = createBox("mb-2 size-10 items-center justify-center rounded-control bg-muted");

type ActionProps = BoxProps & {
  variant?: "default" | "destructive" | "danger" | "outline";
  disabled?: boolean;
  onClick?: unknown;
  onPress?: unknown;
};

/** Closes the dialog after a press, unless the handler calls `preventDefault` (like the web component). */
function AlertDialogAction({
  className,
  children,
  variant = "default",
  disabled,
  loading,
  loadingLabel,
  onClick,
  onPress,
}: ActionProps & Pick<ButtonProps, "loading" | "loadingLabel">) {
  const { setOpen } = useContext(ModalContext);
  return (
    <Button
      variant={variant}
      size="action"
      className={cn("flex-1", className)}
      disabled={disabled}
      loading={loading}
      loadingLabel={loadingLabel}
      onPress={() => {
        let stay = false;
        call(onPress ?? onClick, { preventDefault: () => (stay = true) });
        if (!stay) setOpen(false);
      }}
    >
      {children}
    </Button>
  );
}
function AlertDialogCancel({ className, children, disabled, onClick, onPress }: ActionProps) {
  return (
    <ModalToggle to={false}>
      <Button
        variant="outline"
        size="action"
        className={cn("flex-1", className)}
        disabled={disabled}
        onPress={() => call(onPress ?? onClick)}
      >
        {children ?? "Cancel"}
      </Button>
    </ModalToggle>
  );
}

export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogTitle,
  AlertDialogTrigger,
};
