import { useMemo, useRef } from "react";

const QUICK_MS = 500;

type Press = "send" | "cancel" | "stop";

/**
 * Send, the button that cancels it, and Stop have the same place. The second click of a double click
 * must not do something different from the first one. The same action again always goes through: a new
 * Send can follow at once. An ignored press does not move the time, so it cannot block a button.
 */
export function useOnePress() {
  const last = useRef<{ press: Press; at: number } | null>(null);
  return useMemo(
    () => ({
      press(press: Press, action: () => void): void {
        const before = last.current;
        if (before && before.press !== press && Date.now() - before.at < QUICK_MS) return;
        last.current = { press, at: Date.now() };
        action();
      },
      /** The User changed the text after a cancel or a stop, so the next Send is a new one. */
      edited(): void {
        if (last.current?.press !== "send") last.current = null;
      },
    }),
    [],
  );
}
