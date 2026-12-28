import * as React from "react";

/**
 * Remembers the control that had the focus when a dialog opened, and gives the focus back to it. Most dialogs open
 * from state and have no Trigger. Radix UI (the Drawer) then leaves the focus on `<body>`. Base UI loses the control
 * when an `autoFocus` field takes the focus first, or when the dialog becomes a drawer in a narrow window.
 */
interface Opener {
  control: HTMLElement | null;
  /** From `shared`: the dialog is still open when its content closes, because the other form replaces it. */
  stays: React.RefObject<boolean> | null;
  shared: boolean;
}
const OpenerContext = React.createContext<Opener | null>(null);

function findOpener(): HTMLElement | null {
  const focused = typeof document === "undefined" ? null : document.activeElement;
  if (!(focused instanceof HTMLElement) || focused === document.body) return null;
  // A menu closes when its item opens the dialog, so use the button of the menu.
  const menu = focused.closest('[role="menu"]');
  return menu ? document.getElementById(menu.getAttribute("aria-labelledby") ?? "") : focused;
}

/** Put it around a dialog root. `shared`: around a dialog and a drawer that replace each other. */
export function ReturnFocus({
  open = false,
  shared = false,
  children,
}: {
  open?: boolean | undefined;
  shared?: boolean;
  children?: React.ReactNode;
}) {
  const outer = React.use(OpenerContext);
  const [wasOpen, setWasOpen] = React.useState(false);
  const [control, setControl] = React.useState<HTMLElement | null>(null);
  // During the render, because an `autoFocus` field takes the focus before the first effect.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setControl(findOpener());
  }
  const stays = React.useRef(false);
  React.useLayoutEffect(() => {
    stays.current = open;
    return () => {
      stays.current = false;
    };
  }, [open]);
  const value = React.useMemo<Opener>(
    () => (outer?.shared ? { ...outer, shared: false } : { control, stays: shared ? stays : null, shared }),
    [outer, control, shared],
  );
  return <OpenerContext value={value}>{children}</OpenerContext>;
}

/** A page can draw its button at another place when the window becomes narrow. The first button is gone then. */
function sameName(gone: HTMLElement): HTMLElement | undefined {
  const name = gone.getAttribute("aria-label");
  if (!name) return undefined;
  return [...gone.ownerDocument.querySelectorAll<HTMLElement>(gone.tagName)].find(
    (e) => e.getAttribute("aria-label") === name && !e.closest("[inert],[hidden]"),
  );
}

/** The `finalFocus` of Base UI: the control, `true` for the default of Base UI, or `false` for no change. */
export function useOpener() {
  const opener = React.use(OpenerContext);
  return () => {
    if (opener?.stays?.current) return false;
    const control = opener?.control;
    if (!control) return true;
    return control.isConnected ? control : (sameName(control) ?? true);
  };
}

/** The `onCloseAutoFocus` of Radix UI. It does nothing when another control already has the focus. */
export function useReturnFocus(onCloseAutoFocus?: (event: Event) => void) {
  const opener = useOpener();
  return (event: Event) => {
    onCloseAutoFocus?.(event);
    if (event.defaultPrevented) return;
    const target = opener();
    if (target === true) return;
    const focused = document.activeElement;
    if (target && focused && focused !== document.body) return;
    event.preventDefault();
    if (target) target.focus({ preventScroll: true });
  };
}
