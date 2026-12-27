import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { XIcon } from "lucide-react";
import * as React from "react";
import { cn } from "../../lib/cn";
import { Button } from "./button";
import { isUnderRadixLayer, useRadixLayers } from "../../lib/radix-layers";

/**
 * The web Dialog on Base UI, with the props and the look of `dialog.web.tsx` (ADR 0014). Only the Settings Modal
 * uses it. All other dialogs stay on Radix UI until #88 replaces `dialog.web.tsx` with this file. The name has no
 * `.web`, because only `settings-modal.web.tsx` imports it and it must not get a native twin or a public export.
 */
interface DialogProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: React.ReactNode;
}

interface Layers {
  /** The last key or pointer press started while a Radix UI layer was open above this dialog. */
  pressedUnderLayer: React.RefObject<boolean>;
  actions: React.RefObject<DialogPrimitive.Root.Actions | null>;
}
const LayersContext = React.createContext<Layers | null>(null);

function Dialog({ onOpenChange, children, ...props }: DialogProps) {
  const pressedUnderLayer = React.useRef(false);
  const actions = React.useRef<DialogPrimitive.Root.Actions | null>(null);
  const layers = React.useMemo(() => ({ pressedUnderLayer, actions }), []);
  return (
    <LayersContext value={layers}>
      <DialogPrimitive.Root
        actionsRef={actions}
        onOpenChange={(open, details) => {
          const dismissed = details.reason === "escape-key" || details.reason === "outside-press";
          // That press belongs to the menu or dialog above. It must not close this dialog too.
          if (dismissed && pressedUnderLayer.current) details.cancel();
          else onOpenChange?.(open);
        }}
        {...props}
      >
        {children}
      </DialogPrimitive.Root>
    </LayersContext>
  );
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  ...props
}: Omit<DialogPrimitive.Popup.Props, "className"> & { className?: string; showCloseButton?: boolean }) {
  const layers = React.use(LayersContext);
  const [portal, setPortal] = React.useState<HTMLElement | null>(null);
  const opener = useRadixLayers(portal, {
    onPress: () => {
      if (layers && portal) layers.pressedUnderLayer.current = isUnderRadixLayer(portal);
    },
    close: () => layers?.actions.current?.close(),
  });
  return (
    <DialogPrimitive.Portal ref={setPortal} data-slot="dialog-portal">
      <DialogPrimitive.Backdrop
        data-slot="dialog-overlay"
        className="fixed inset-0 isolate z-50 bg-alpha-black-10 duration-100 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
      />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        finalFocus={() => (opener.current?.isConnected ? opener.current : true)}
        className={cn(
          "fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-surface bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/10 duration-100 outline-none sm:max-w-sm data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            render={<Button variant="ghost" className="absolute top-2 right-2" size="icon-sm" />}
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  );
}

function DialogTitle({ className, ...props }: Omit<DialogPrimitive.Title.Props, "className"> & { className?: string }) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-sm leading-none font-medium", className)}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: Omit<DialogPrimitive.Description.Props, "className"> & { className?: string }) {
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

export { Dialog, DialogContent, DialogDescription, DialogTitle };
