import { useCallback, useEffect, useRef, useState } from "react";
import { useFeaturesConfig } from "../../app/config";

const DEBOUNCE_MS = 150;

export interface ComposerDraft {
  initialValue: string;
  getCurrent: () => string;
  onChange: (value: string) => void;
  flush: () => void;
  clear: () => void;
}

/**
 * Persists a Composer draft in app storage under `key`. Reads synchronously on mount,
 * debounces writes while typing, and flushes any pending edit on thread switch or unmount.
 */
export function useComposerDraft(key: string): ComposerDraft {
  const { storage } = useFeaturesConfig();
  const [initialValue] = useState(() => storage.get(key) ?? "");
  const keyRef = useRef(key);
  const latestRef = useRef(initialValue);
  const dirtyRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const getCurrent = useCallback(() => {
    if (keyRef.current !== key) return storage.get(key) ?? "";
    return latestRef.current;
  }, [key, storage]);

  const flush = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (dirtyRef.current) {
      dirtyRef.current = false;
      storage.set(keyRef.current, latestRef.current);
    }
  }, [storage]);

  const onChange = useCallback(
    (value: string) => {
      keyRef.current = key;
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
    keyRef.current = key;
    latestRef.current = "";
    dirtyRef.current = false;
    storage.set(key, "");
  }, [key, storage]);

  useEffect(() => {
    if (keyRef.current !== key) {
      keyRef.current = key;
      latestRef.current = storage.get(key) ?? "";
      dirtyRef.current = false;
    }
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

  return { initialValue, getCurrent, onChange, flush, clear };
}
