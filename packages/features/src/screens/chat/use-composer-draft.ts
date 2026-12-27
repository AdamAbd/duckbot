import { useCallback, useEffect, useRef, useState } from "react";
import { useUserText } from "../../app/config";

const DEBOUNCE_MS = 150;

export interface ComposerDraft {
  initialValue: string;
  getCurrent: () => string;
  onChange: (value: string) => void;
  flush: () => void;
  clear: () => void;
}

/**
 * Persists a Composer draft of the signed-in User under `key` (`UserText`). Reads synchronously on
 * mount, debounces writes while typing, and flushes any pending edit on thread switch or unmount.
 */
export function useComposerDraft(key: string): ComposerDraft {
  const userText = useUserText();
  const [initialValue] = useState(() => userText.get(key) ?? "");
  const keyRef = useRef(key);
  const latestRef = useRef(initialValue);
  const dirtyRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const getCurrent = useCallback(() => {
    if (keyRef.current !== key) return userText.get(key) ?? "";
    return latestRef.current;
  }, [key, userText]);

  const flush = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (dirtyRef.current) {
      dirtyRef.current = false;
      userText.set(keyRef.current, latestRef.current);
    }
  }, [userText]);

  const onChange = useCallback(
    (value: string) => {
      keyRef.current = key;
      latestRef.current = value;
      dirtyRef.current = true;
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        dirtyRef.current = false;
        userText.set(key, latestRef.current);
      }, DEBOUNCE_MS);
    },
    [key, userText],
  );

  const clear = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    keyRef.current = key;
    latestRef.current = "";
    dirtyRef.current = false;
    userText.set(key, "");
  }, [key, userText]);

  useEffect(() => {
    if (keyRef.current !== key) {
      keyRef.current = key;
      latestRef.current = userText.get(key) ?? "";
      dirtyRef.current = false;
    }
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (dirtyRef.current) {
        dirtyRef.current = false;
        userText.set(key, latestRef.current);
      }
    };
  }, [key, userText]);

  return { initialValue, getCurrent, onChange, flush, clear };
}
