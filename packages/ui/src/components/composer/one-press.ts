import { useCallback, useRef } from "react";

const QUICK_MS = 500;

/**
 * Send, the button that cancels it, and Stop have the same place. The second click of a double click, or a
 * key that stays down, must not undo the first one.
 */
export function useOnePress(): (action: () => void) => void {
  const last = useRef(0);
  return useCallback((action) => {
    const quick = Date.now() - last.current < QUICK_MS;
    last.current = Date.now();
    if (!quick) action();
  }, []);
}
