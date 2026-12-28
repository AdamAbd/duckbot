import * as React from "react";
import { ReturnFocus, useOpener } from "./return-focus";

/**
 * Dialogs, menus and lists that open over the page. Base UI knows only the layers in its own React tree. It does not
 * know a dialog beside it (Settings above the Bot Panel) or a Radix UI layer (the Drawer, from Vaul). The page order
 * tells which layer is on top: a layer that opens later comes later in the document.
 */
const RADIX_LAYER = ["dialog", "alertdialog", "menu", "listbox"]
  .map((role) => `[role="${role}"][data-state="open"]`)
  .join(",");
const OPEN_LAYER = [
  RADIX_LAYER,
  ...["dialog", "alertdialog", "menu"].map((role) => `[role="${role}"][data-open]`),
  ...["select", "combobox"].map((name) => `[data-slot="${name}-content"][data-open]`),
].join(",");

/** `own` is a dialog, or the portal around it. */
function layersAbove(own: HTMLElement, selector: string) {
  return [...own.ownerDocument.querySelectorAll<HTMLElement>(selector)].filter(
    (layer) =>
      layer !== own &&
      layer.parentElement !== own &&
      Boolean(own.compareDocumentPosition(layer) & Node.DOCUMENT_POSITION_FOLLOWING),
  );
}

/**
 * True after a key or a pointer press that started under another layer. That press belongs to the layer on top, so it
 * must not close `own` too. `window` runs before the listeners of both libraries, which close the top layer.
 */
function usePressedUnderLayer(own: HTMLElement | null, pressed: React.RefObject<boolean>) {
  React.useLayoutEffect(() => {
    if (!own) return;
    const view = own.ownerDocument.defaultView ?? window;
    const listeners = new AbortController();
    const onPress = () => {
      pressed.current = layersAbove(own, OPEN_LAYER).length > 0;
    };
    for (const type of ["pointerdown", "keydown"])
      view.addEventListener(type, onPress, { capture: true, signal: listeners.signal });
    return () => listeners.abort();
  }, [own, pressed]);
}

type Escape = (event: KeyboardEvent) => void;
interface DialogLayerState {
  pressed: React.RefObject<boolean>;
  onEscape: React.RefObject<Escape | undefined>;
}
const DialogLayerContext = React.createContext<DialogLayerState | null>(null);

/** The element that gets the menus and lists of a Drawer. `null`: they go to their usual place. */
const ContainerContext = React.createContext<HTMLElement | null>(null);

/** `container` of the portal of a menu, list or popover. */
export function useLayerContainer() {
  return React.use(ContainerContext) ?? undefined;
}

interface ChangeDetails {
  reason: string;
  event: Event;
  cancel: () => void;
  allowPropagation: () => void;
}

/** Put it around the root of a Base UI dialog, and use `useDialogLayer` in its content. */
export function DialogLayer<Details extends ChangeDetails>({
  open,
  onOpenChange,
  children,
}: {
  open: boolean | undefined;
  onOpenChange: ((open: boolean, details: Details) => void) | undefined;
  children: (onOpenChange: (open: boolean, details: Details) => void) => React.ReactNode;
}) {
  const pressed = React.useRef(false);
  const onEscape = React.useRef<Escape | undefined>(undefined);
  const layer = React.useMemo(() => ({ pressed, onEscape }), []);
  const change = (next: boolean, details: Details) => {
    const escape = details.reason === "escape-key";
    if ((escape || details.reason === "outside-press") && pressed.current) {
      // The focus can still be in this dialog just after another one opens above it. Let the key go to that one.
      details.allowPropagation();
      return details.cancel();
    }
    if (escape && onEscape.current) {
      onEscape.current(details.event as KeyboardEvent);
      if (details.event.defaultPrevented) return details.cancel();
    }
    onOpenChange?.(next, details);
  };
  return (
    <ReturnFocus open={open}>
      <DialogLayerContext value={layer}>
        <ContainerContext value={null}>{children(change)}</ContainerContext>
      </DialogLayerContext>
    </ReturnFocus>
  );
}

export function useDialogLayer(onEscapeKeyDown?: Escape) {
  const own = React.use(DialogLayerContext);
  const fallback = React.useRef(false);
  const [portal, setPortal] = React.useState<HTMLElement | null>(null);
  const opener = useOpener();
  usePressedUnderLayer(portal, own?.pressed ?? fallback);
  useFocusInside(portal);
  usePauseBelow(portal);
  React.useLayoutEffect(() => {
    if (own) own.onEscape.current = onEscapeKeyDown;
  });
  const finalFocus = () => {
    const focused = document.activeElement;
    // Another control already has the focus.
    if (focused && focused !== document.body && !portal?.contains(focused)) return false;
    return opener();
  };
  return { portal, setPortal, finalFocus };
}

/** Another layer can give the focus to the page behind when it closes. Base UI does not bring it back. */
function useFocusInside(portal: HTMLElement | null) {
  const last = React.useRef<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    if (!portal) return;
    // An `autoFocus` field took the focus before this effect.
    const { activeElement } = portal.ownerDocument;
    if (activeElement instanceof HTMLElement && portal.contains(activeElement)) last.current = activeElement;
    let returning = false;
    const onFocus = ({ target }: FocusEvent) => {
      if (returning || !(target instanceof HTMLElement)) return;
      if (portal.contains(target)) {
        last.current = target;
        return;
      }
      // Base UI still has to set the first focus.
      if (!last.current) return;
      const popup = portal.querySelector<HTMLElement>(':scope > [role$="dialog"][data-open]');
      if (!popup || layersAbove(portal, OPEN_LAYER).length > 0) return;
      returning = true;
      (last.current.isConnected ? last.current : popup).focus({ preventScroll: true });
      returning = false;
    };
    portal.ownerDocument.addEventListener("focusin", onFocus);
    return () => portal.ownerDocument.removeEventListener("focusin", onFocus);
  }, [portal]);
}

/**
 * A Drawer below holds the focus and blocks the pointer and the wheel on the rest of the page. Pause it until this
 * dialog closes.
 */
function usePauseBelow(portal: HTMLElement | null) {
  React.useLayoutEffect(() => {
    if (!portal) return;
    const above = layersAbove(portal, RADIX_LAYER);
    const paused = [...portal.ownerDocument.querySelectorAll<HTMLElement>(RADIX_LAYER)].filter(
      (layer) => !layer.inert && !above.includes(layer),
    );
    if (paused.length === 0) return;
    for (const layer of paused) layer.inert = true;
    const underDrawer = () => layersAbove(portal, RADIX_LAYER).length > 0;
    const syncPointer = () => {
      portal.style.pointerEvents = underDrawer() ? "none" : "auto";
    };
    syncPointer();
    const observer = new MutationObserver(syncPointer);
    observer.observe(portal.ownerDocument.body, { childList: true });
    const listeners = new AbortController();
    const keep = (event: Event) => {
      if (!underDrawer()) event.stopPropagation();
    };
    for (const type of ["wheel", "touchmove"]) portal.addEventListener(type, keep, { signal: listeners.signal });
    return () => {
      listeners.abort();
      observer.disconnect();
      for (const layer of paused) layer.inert = false;
    };
  }, [portal]);
}

/**
 * For the Drawer, which stays on Radix UI. Its menus and lists open inside it, because it blocks the rest of the page.
 * `guard` ignores the key or the press that closes a layer above the Drawer.
 */
export function useDrawerLayer() {
  const pressed = React.useRef(false);
  const [content, setContent] = React.useState<HTMLElement | null>(null);
  usePressedUnderLayer(content, pressed);
  const guard = <E extends Event>(handler?: (event: E) => void) => {
    return (event: E) => {
      if (pressed.current) event.preventDefault();
      else handler?.(event);
    };
  };
  return { content, setContent, guard, Container: ContainerContext };
}

/**
 * For a panel beside the page, which is not a dialog: the page stays active. The panel takes the focus when it opens
 * and gives it back when it closes. Escape works from the panel, and when no control has the focus.
 */
export function usePanelLayer(keyboard: { page: string; onEscape: () => void } | undefined) {
  const pressed = React.useRef(false);
  const [panel, setPanel] = React.useState<HTMLElement | null>(null);
  const on = keyboard !== undefined;
  usePressedUnderLayer(on ? panel : null, pressed);
  const escape = React.useEffectEvent(() => keyboard?.onEscape());

  React.useEffect(() => {
    if (!on || !panel) return;
    const doc = panel.ownerDocument;
    const opener = doc.activeElement;
    if (!panel.contains(opener)) panel.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || pressed.current) return;
      if (event.target === doc.body || panel.contains(event.target as Node)) escape();
    };
    doc.addEventListener("keydown", onKey);
    return () => {
      doc.removeEventListener("keydown", onKey);
      // The panel is gone, so its focus went to the body. Another control can have the focus already.
      if (doc.activeElement === doc.body && opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, [on, panel]);

  const page = keyboard?.page;
  React.useEffect(() => {
    // The control that opened the page is gone with the last page.
    if (page !== undefined && panel && panel.ownerDocument.activeElement === panel.ownerDocument.body)
      panel.focus({ preventScroll: true });
  }, [page, panel]);
  return setPanel;
}
