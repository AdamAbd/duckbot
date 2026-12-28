import { createContext, useContext, type ReactNode } from "react";
import type { Navigation } from "../../navigation";

/**
 * Overlay navigation seam (routes.md "Overlays and Panels"). The Settings Modal and the Bot Panel
 * live in query parameters of the current route, so they need only: read the search params, change
 * them, and go to another route. Each app can supply its own router-backed implementation through
 * `OverlayNavigationProvider`; `app/hosts.tsx` bridges the shared `useNavigation()` (TanStack Router on
 * web and Desktop, Expo Router on mobile). Without a provider the hosts stay closed.
 */
export interface OverlayNavigation {
  /** Path of the current route, for example `/chat/chief-of-staff`. */
  pathname: string;
  /** Current search params. Treat as read-only. */
  search: URLSearchParams;
  /** Current hash without `#`, for example `notifications`. */
  hash: string;
  /**
   * Change search params on the current route. `null` deletes a key. `hash: null` clears the hash.
   * `replace` replaces the history entry (default: push).
   */
  setParams(update: Record<string, string | null>, options?: { replace?: boolean; hash?: string | null }): void;
  /** Go to another route, for example `/sign-in` or `/routines?bot=chief-of-staff`. */
  navigate(to: string): void;
  /** See `Navigation`. */
  guard?: Navigation["guard"];
}

const OverlayNavigationContext = createContext<OverlayNavigation | null>(null);

export function OverlayNavigationProvider({ value, children }: { value: OverlayNavigation; children: ReactNode }) {
  return <OverlayNavigationContext.Provider value={value}>{children}</OverlayNavigationContext.Provider>;
}

/** Apply a params update to a search string. Pure (tested). */
export function applyParams(search: string, update: Record<string, string | null>): string {
  const params = new URLSearchParams(search);
  for (const [key, value] of Object.entries(update)) {
    if (value === null) params.delete(key);
    else params.set(key, value);
  }
  // `?settings` (mobile index) has an empty value: keep it as a bare key.
  const out = params.toString().replace(/=(&|$)/g, "$1");
  return out ? `?${out}` : "";
}

/** No provider: nothing is open and nothing navigates. */
const CLOSED: OverlayNavigation = {
  pathname: "/",
  search: new URLSearchParams(),
  hash: "",
  setParams: () => {},
  navigate: () => {},
};

/** The app's overlay navigation (see `OverlayNavigationProvider`). */
export function useOverlayNavigation(): OverlayNavigation {
  return useContext(OverlayNavigationContext) ?? CLOSED;
}
