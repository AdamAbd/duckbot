import { useLocation, useRouter } from "@tanstack/react-router";
import { useMemo, type ReactNode } from "react";
import { NavigationProvider, parseSearch, resolveHref, type Navigation } from "./navigation";

/**
 * TanStack Router backing for the navigation seam (web and Desktop). Import from
 * `@duckbot/features/tanstack` inside the router tree (root route component).
 */
export function TanstackNavigation({ children }: { children: ReactNode }) {
  const router = useRouter();
  const location = useLocation();
  const value = useMemo<Navigation>(() => {
    const state = {
      pathname: location.pathname,
      search: parseSearch(location.searchStr),
      hash: location.hash.replace(/^#/, ""),
    };
    return {
      ...state,
      navigate: (to, options) => void router.navigate({ href: resolveHref(state, to), replace: options?.replace }),
      back: () => router.history.back(),
    };
  }, [router, location.pathname, location.searchStr, location.hash]);
  return <NavigationProvider value={value}>{children}</NavigationProvider>;
}
