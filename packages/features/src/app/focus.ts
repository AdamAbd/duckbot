import { focusManager } from "@tanstack/react-query";
import { useEffect, useEffectEvent } from "react";

/** Runs when the User comes back to the app. Each app reports it to `focusManager`. */
export function useOnAppFocus(onFocus: () => void): void {
  const run = useEffectEvent(onFocus);
  useEffect(
    () =>
      focusManager.subscribe((focused) => {
        if (focused) run();
      }),
    [],
  );
}
