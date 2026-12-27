import { useEffect, useRef, useState } from "react";

/** A shorter wait shows no spinner, so the label does not flash (Figma `Button`, Loading). */
const SHOW_AFTER_MS = 300;

/**
 * Loading rules of `Button` for web and native. The button locks at once. `showing` is true after
 * 0.3 s, or at once when the button appears in this state.
 */
export function useButtonLoading(loading: boolean | undefined) {
  const [late, setLate] = useState(Boolean(loading));
  const sent = useRef(false);
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setLate(true), SHOW_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [loading]);
  /** Runs `action`, unless the button waits. A parent sets `loading` a moment after the click. */
  const press = (action: () => void): boolean => {
    if (loading || sent.current) return false;
    if (loading === undefined) {
      action();
      return true;
    }
    sent.current = true;
    try {
      action();
    } finally {
      // After the timer that TanStack Query uses to publish `isPending`.
      setTimeout(() => {
        sent.current = false;
      }, 0);
    }
    return true;
  };
  return { showing: Boolean(loading) && late, press };
}
