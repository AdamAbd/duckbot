import { useIsMobile } from "../../hooks/use-mobile";
import { ReturnFocus } from "../../lib/return-focus";
import { ButtonAction } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "../ui/drawer";
import type { ActionDialogProps, DialogAction } from "./action-dialog.types";

function ActionButton({ action, tone }: { action: DialogAction; tone: "primary" | "secondary" | "danger" }) {
  return (
    <ButtonAction
      type="button"
      tone={tone}
      disabled={action.disabled}
      loading={action.loading ?? false}
      loadingLabel={action.loadingLabel}
      onClick={action.onAction}
    >
      {action.label}
    </ButtonAction>
  );
}

export function ActionDialog({
  open,
  onOpenChange,
  title,
  media,
  description,
  children,
  error,
  primaryAction,
  secondaryAction,
  danger = false,
  wide = false,
}: ActionDialogProps) {
  const phone = useIsMobile();
  const locked = primaryAction?.loading ?? false;
  const change = (next: boolean) => {
    if (next || !locked) onOpenChange(next);
  };
  const content = {
    ...(danger ? { role: "alertdialog" } : {}),
    // Without a description, tell the drawer (Radix UI) that this is deliberate.
    ...(description ? {} : { "aria-describedby": undefined }),
  };
  const heading = (
    <>
      {media}
      <span className="min-w-0 wrap-break-word">{title}</span>
    </>
  );
  const problem = error ? (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  ) : null;
  const main = primaryAction ? <ActionButton action={primaryAction} tone={danger ? "danger" : "primary"} /> : null;
  const second =
    secondaryAction !== undefined
      ? secondaryAction
      : primaryAction
        ? { label: "Cancel", disabled: locked, onAction: () => change(false) }
        : null;
  const other = second ? <ActionButton action={second} tone="secondary" /> : null;

  const layer = phone ? (
    <Drawer open={open} onOpenChange={change} dismissible={!locked}>
      <DrawerContent {...content}>
        <DrawerHeader className="gap-1 group-data-[vaul-drawer-direction=bottom]/drawer-content:text-left">
          <DrawerTitle className="flex items-center gap-2 font-semibold">{heading}</DrawerTitle>
          {description ? <DrawerDescription>{description}</DrawerDescription> : null}
        </DrawerHeader>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-4 py-1">
          {children}
          {problem}
        </div>
        {main || other ? (
          <DrawerFooter>
            {main}
            {other}
          </DrawerFooter>
        ) : null}
      </DrawerContent>
    </Drawer>
  ) : (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent
        {...content}
        className={wide ? "flex max-h-[85dvh] flex-col sm:max-w-[440px]" : "flex max-h-[85dvh] flex-col"}
        raisedClose={wide}
        closeDisabled={locked}
      >
        <DialogHeader className="shrink-0 pr-8">
          <DialogTitle className="flex items-center gap-2 font-semibold">{heading}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        {children || problem ? (
          // The padding leaves room for the focus rings, which a scroll area cuts off.
          <div className="-mx-6 -my-1 flex min-h-0 flex-col gap-4 overflow-y-auto px-6 py-1">
            {children}
            {problem}
          </div>
        ) : null}
        {main || other ? (
          <DialogFooter className="shrink-0">
            {other}
            {main}
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
  // One opener for both, because the window can become narrow or wide while the dialog is open.
  return (
    <ReturnFocus open={open} shared>
      {layer}
    </ReturnFocus>
  );
}
