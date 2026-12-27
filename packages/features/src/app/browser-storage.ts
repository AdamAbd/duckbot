import type { UiStorage } from "./user-text";

/** `localStorage` for web and Desktop. When it is not available, the UI has no memory. */
export const browserStorage: UiStorage = {
  get(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      if (value === "") window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    } catch {
      // Private mode or full storage: UI memory only.
    }
  },
  keys() {
    try {
      return Object.keys(window.localStorage);
    } catch {
      return [];
    }
  },
  onChange(listener) {
    // The browser sends no `storage` event to a page in the back/forward cache.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) listener();
    };
    window.addEventListener("storage", listener);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("storage", listener);
      window.removeEventListener("pageshow", onPageShow);
    };
  },
};
