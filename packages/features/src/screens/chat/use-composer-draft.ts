import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useUserText } from "../../app/config";

const DEBOUNCE_MS = 150;

export interface ComposerDraft {
  initialValue: string;
  revision: number;
  getCurrent: () => string;
  onChange: (value: string) => void;
  flush: () => void;
  clear: () => void;
}

/**
 * Persists a Composer draft of the signed-in User under `key` (`UserText`). Reads synchronously on
 * mount, debounces writes while typing, and flushes any pending edit on thread switch or unmount.
 */
export function useComposerDraft(key: string, focused = true): ComposerDraft {
  const userText = useUserText();
  const [initialValue] = useState(() => userText.get(key) ?? "");
  const [revision, setRevision] = useState(0);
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

  useLayoutEffect(() => {
    if (keyRef.current !== key) {
      keyRef.current = key;
      latestRef.current = userText.get(key) ?? "";
      dirtyRef.current = false;
    }
    return flush;
  }, [flush, key, userText]);

  // Expo keeps earlier screens mounted. Save before another screen reads this draft.
  // The Composer reads its default value only on mount. Replace it only if the saved text changed.
  useLayoutEffect(() => {
    if (!focused) {
      flush();
      return;
    }
    const saved = userText.get(key) ?? "";
    if (saved !== latestRef.current && !dirtyRef.current) {
      latestRef.current = saved;
      setRevision((value) => value + 1);
    }
  }, [flush, focused, key, userText]);

  return { initialValue, revision, getCurrent, onChange, flush, clear };
}
