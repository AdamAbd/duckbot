import { useCallback, useEffect, useRef, useState } from "react";
import { useFeaturesConfig } from "../../app/config";

const DEBOUNCE_MS = 150;

export interface ComposerDraft {
  initialValue: string;
  onChange: (value: string) => void;
  clear: () => void;
}

/**
 * Persists a Composer draft in app storage under `key`. Reads synchronously on mount,
 * debounces writes while typing, and flushes any pending edit on unmount.
 */
export function useComposerDraft(key: string): ComposerDraft {
  const { storage } = useFeaturesConfig();
  const [initialValue] = useState(() => storage.get(key) ?? "");
  const latestRef = useRef(initialValue);
  const dirtyRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onChange = useCallback(
    (value: string) => {
      latestRef.current = value;
      dirtyRef.current = true;
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        dirtyRef.current = false;
        storage.set(key, latestRef.current);
      }, DEBOUNCE_MS);
    },
    [key, storage],
  );

  const clear = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    latestRef.current = "";
    dirtyRef.current = false;
    storage.set(key, "");
  }, [key, storage]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (dirtyRef.current) {
        dirtyRef.current = false;
        storage.set(key, latestRef.current);
      }
    };
  }, [key, storage]);

  return { initialValue, onChange, clear };
}
