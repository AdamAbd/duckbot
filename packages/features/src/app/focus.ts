import { focusManager } from "@tanstack/react-query";
import { useEffect, useEffectEvent } from "react";

/**
 * Runs when the User comes back to the app. `focusManager` covers a hidden tab and the mobile app.
 * A Desktop window that only loses the focus stays visible, so the window event is necessary too.
 */
export function useOnAppFocus(onFocus: () => void): void {
  const run = useEffectEvent(onFocus);
  useEffect(() => {
    const stop = focusManager.subscribe((focused) => {
      if (focused) run();
    });
    if (typeof window === "undefined" || !window.addEventListener) return stop;
    const onWindow = () => run();
    window.addEventListener("focus", onWindow);
    return () => {
      stop();
      window.removeEventListener("focus", onWindow);
    };
  }, []);
}
