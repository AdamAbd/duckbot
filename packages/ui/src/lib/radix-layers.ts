import * as React from "react";

/**
 * Lets a Base UI dialog share the page with Radix UI layers during the migration (ADR 0014). Each library keeps its
 * own list of open layers, so neither knows when the other one is on top. The page order tells it: a layer that
 * opens later comes later in `<body>`. Delete this file when no Radix UI layer can open together with a Base UI one.
 */
const OPEN_LAYER = ["dialog", "alertdialog", "menu", "listbox"]
  .map((role) => `[role="${role}"][data-state="open"]`)
  .join(",");

function openLayers(portal: HTMLElement) {
  const layers = [...portal.ownerDocument.querySelectorAll<HTMLElement>(OPEN_LAYER)];
  const isAbove = (layer: HTMLElement) =>
    Boolean(portal.compareDocumentPosition(layer) & Node.DOCUMENT_POSITION_FOLLOWING);
  return { above: layers.filter(isAbove), below: layers.filter((layer) => !isAbove(layer)) };
}

/** A menu, list or dialog from Radix UI is open above the Base UI dialog in `portal`. */
export function isUnderRadixLayer(portal: HTMLElement): boolean {
  return openLayers(portal).above.length > 0;
}

/** Returns the control that must get the focus when the dialog closes, if a closing menu gave the focus to it. */
export function useRadixLayers(portal: HTMLElement | null, handlers: { onPress: () => void; close: () => void }) {
  const latest = React.useRef(handlers);
  const opener = React.useRef<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    latest.current = handlers;
  });
  React.useLayoutEffect(() => {
    if (!portal) return;
    const view = portal.ownerDocument.defaultView ?? window;
    const listeners = new AbortController();
    const { signal } = listeners;
    let pressed = false;
    const onPress = () => {
      pressed = true;
      latest.current.onPress();
    };
    // `window` runs before the capture listeners of Radix UI, which close the layer above.
    view.addEventListener("pointerdown", onPress, { capture: true, signal });
    view.addEventListener("keydown", onPress, { capture: true, signal });

    // Radix UI moves the focus outside when a layer above closes: a menu gives it to its trigger on the page. A dialog
    // leaves it on `<body>` when the control that opened it is gone. Base UI does not bring it back, so do it here.
    let lastFocused: HTMLElement | null = null;
    let returning = false;
    opener.current = null;
    portal.ownerDocument.addEventListener(
      "focusin",
      ({ target }) => {
        if (returning || !(target instanceof HTMLElement)) return;
        if (portal.contains(target)) lastFocused = target;
        else if (!isUnderRadixLayer(portal)) {
          if (!pressed) opener.current ??= target;
          const back = lastFocused?.isConnected ? lastFocused : portal.querySelector<HTMLElement>('[role="dialog"]');
          returning = true;
          back?.focus({ preventScroll: true });
          returning = false;
        }
      },
      { signal },
    );

    const { below } = openLayers(portal);
    if (below.length === 0) return () => listeners.abort();

    // A modal Radix UI layer is open below, for example the Bot Panel. It holds the focus, blocks the pointer and the
    // wheel on the rest of the page, and closes on Escape or on a press outside. Pause it until this dialog closes.
    const paused = below.filter((layer) => !layer.inert);
    for (const layer of paused) layer.inert = true;
    const syncPointer = () => {
      portal.style.pointerEvents = isUnderRadixLayer(portal) ? "none" : "auto";
    };
    syncPointer();
    const observer = new MutationObserver(syncPointer);
    observer.observe(portal.ownerDocument.body, { childList: true });
    for (const type of ["pointerdown", "wheel", "touchmove"]) {
      portal.addEventListener(
        type,
        (event) => {
          if (!isUnderRadixLayer(portal)) event.stopPropagation();
        },
        { signal },
      );
    }
    view.addEventListener(
      "keydown",
      (event) => {
        // 229: Safari ends the composition before the Escape that cancels it.
        const composing = event.isComposing || event.keyCode === 229;
        if (event.key !== "Escape" || composing || isUnderRadixLayer(portal)) return;
        event.preventDefault();
        event.stopPropagation();
        latest.current.close();
      },
      { capture: true, signal },
    );
    return () => {
      listeners.abort();
      observer.disconnect();
      for (const layer of paused) layer.inert = false;
    };
  }, [portal]);
  return opener;
}
