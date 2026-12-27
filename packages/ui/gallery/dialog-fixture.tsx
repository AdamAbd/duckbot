import { Dialog as Base } from "@base-ui/react/dialog";
import * as SDK from "@ui-sdk/react/dialog";
import { Dialog as Radix } from "radix-ui";
import { Fragment, type ReactNode } from "react";

const sdk = {
  Root: SDK.Dialog,
  Trigger: SDK.DialogTrigger,
  Portal: Fragment,
  Title: SDK.DialogTitle,
  Description: SDK.DialogDescription,
  Close: SDK.DialogClose,
};

export const dialogs = [
  ["Radix UI", Radix, Radix.Content],
  ["Base UI", Base, Base.Popup],
  ["UI SDK", sdk, SDK.DialogContent],
] as const;

export function makeDialog([, Dialog, Popup]: (typeof dialogs)[number]) {
  return function Example({
    title,
    children,
    defaultOpen,
  }: {
    title: string;
    children?: ReactNode;
    defaultOpen?: boolean;
  }) {
    return (
      <Dialog.Root defaultOpen={defaultOpen}>
        <Dialog.Trigger>{title}</Dialog.Trigger>
        <Dialog.Portal>
          <Popup>
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Description>Choose a control style.</Dialog.Description>
            {children}
            <Dialog.Close>Done</Dialog.Close>
          </Popup>
        </Dialog.Portal>
      </Dialog.Root>
    );
  };
}
