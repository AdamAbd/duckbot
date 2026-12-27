import { useState } from "react";

/** State of `Try again`. `onRetry` returns its promise: `waiting` is true until it settles, also after an error. */
export function useRetry(onRetry: (() => unknown) | undefined) {
  const [waiting, setWaiting] = useState(false);
  const retry = async () => {
    setWaiting(true);
    try {
      await onRetry?.();
    } catch {
      // The page that asks to try again shows the error.
    } finally {
      setWaiting(false);
    }
  };
  return { waiting, retry: () => void retry() };
}
