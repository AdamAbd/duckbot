import * as React from "react";

/**
 * Radix UI gives the focus back only to a Trigger. Most dialogs open from state and have no Trigger, so the focus
 * would stay on `<body>`. This remembers the control that had the focus when the dialog opened. Base UI does this
 * itself: delete this file together with the last Radix UI dialog (#88).
 */
const OpenerContext = React.createContext<HTMLElement | null>(null);

function findOpener(): HTMLElement | null {
  const focused = typeof document === "undefined" ? null : document.activeElement;
  if (!(focused instanceof HTMLElement) || focused === document.body) return null;
  // A menu closes when its item opens the dialog, so use the button of the menu.
  const menu = focused.closest('[role="menu"]');
  return menu ? document.getElementById(menu.getAttribute("aria-labelledby") ?? "") : focused;
}

/** Put it around a Radix UI root. */
export function ReturnFocus({ open = false, children }: { open?: boolean | undefined; children?: React.ReactNode }) {
  const [wasOpen, setWasOpen] = React.useState(false);
  const [opener, setOpener] = React.useState<HTMLElement | null>(null);
  // During the render, because an `autoFocus` field takes the focus before the first effect.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpener(findOpener());
  }
  return <OpenerContext value={opener}>{children}</OpenerContext>;
}

/** The `onCloseAutoFocus` of the content. It does nothing when another control already has the focus. */
export function useReturnFocus(onCloseAutoFocus?: (event: Event) => void) {
  const opener = React.use(OpenerContext);
  return (event: Event) => {
    onCloseAutoFocus?.(event);
    const focused = document.activeElement;
    if (event.defaultPrevented || !opener?.isConnected || (focused && focused !== document.body)) return;
    event.preventDefault();
    opener.focus({ preventScroll: true });
  };
}
