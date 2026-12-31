import * as React from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { XIcon } from "lucide-react";
import type { Root, Styled } from "../../lib/base-ui";
import { cn } from "../../lib/cn";
import { DialogLayer, useDialogLayer } from "../../lib/layers";
import { Button } from "./button";

function Dialog({ onOpenChange, ...props }: Root<DialogPrimitive.Root.Props>) {
  return (
    <DialogLayer open={props.open} onOpenChange={onOpenChange}>
      {(change) => <DialogPrimitive.Root onOpenChange={change} {...props} />}
    </DialogLayer>
  );
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({ ...props }: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({ className, ...props }: Styled<DialogPrimitive.Backdrop.Props>) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      // Also above another dialog, where Base UI leaves it out.
      forceRender
      className={cn(
        "fixed inset-0 isolate z-50 bg-alpha-black-10 duration-100 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
        className,
      )}
      {...props}
    />
  );
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  closeDisabled = false,
  raisedClose = false,
  onEscapeKeyDown,
  ...props
}: Styled<DialogPrimitive.Popup.Props> & {
  showCloseButton?: boolean;
  raisedClose?: boolean;
  /** × waits, because a request cannot stop. */
  closeDisabled?: boolean;
  /** `preventDefault()` keeps the dialog open. */
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
}) {
  const { setPortal, finalFocus } = useDialogLayer(onEscapeKeyDown);
  return (
    <DialogPortal ref={setPortal}>
      <DialogOverlay />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        finalFocus={finalFocus}
        className={cn(
          "fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-2xl bg-popover p-6 text-sm text-popover-foreground shadow-solid-dialog ring-1 ring-border duration-100 outline-none sm:max-w-[400px] data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogClose
            render={
              <Button
                variant={raisedClose ? "outline" : "ghost"}
                className={raisedClose ? "absolute top-5 right-5 rounded-full" : "absolute top-5.5 right-4.5"}
                size={raisedClose ? "icon" : "icon-sm"}
                disabled={closeDisabled}
              />
            }
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogClose>
        )}
      </DialogPrimitive.Popup>
    </DialogPortal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="dialog-header" className={cn("flex flex-col gap-1", className)} {...props} />;
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean;
}) {
  return (
    <div data-slot="dialog-footer" className={cn("grid auto-cols-fr grid-flow-col gap-2", className)} {...props}>
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close render={<Button variant="outline" size="action" />}>Close</DialogPrimitive.Close>
      )}
    </div>
  );
}

function DialogTitle({ className, ...props }: Styled<DialogPrimitive.Title.Props>) {
  return (
    <DialogPrimitive.Title data-slot="dialog-title" className={cn("text-base font-medium", className)} {...props} />
  );
}

function DialogDescription({ className, ...props }: Styled<DialogPrimitive.Description.Props>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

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
