import { useLocation, useRouter } from "@tanstack/react-router";
import { useCallback, useMemo, type ReactNode } from "react";
import { NavigationProvider, parseSearch, resolveHref, type LeaveGuard, type Navigation } from "./navigation";

/**
 * TanStack Router backing for the navigation seam (web and Desktop). Import from
 * `@duckbot/features/tanstack` inside the router tree (root route component).
 */
export function TanstackNavigation({ children }: { children: ReactNode }) {
  const router = useRouter();
  const location = useLocation();
  // The history also asks for Back and Forward of the browser. It blocks when the answer is true.
  const guard = useCallback(
    (ask: LeaveGuard) =>
      router.history.block({
        blockerFn: async ({ nextLocation }: { nextLocation: { pathname: string; search: string } }) =>
          !(await ask({ pathname: nextLocation.pathname, search: parseSearch(nextLocation.search) })),
        enableBeforeUnload: false,
      }),
    [router],
  );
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
      guard,
    };
  }, [router, guard, location.pathname, location.searchStr, location.hash]);
  return <NavigationProvider value={value}>{children}</NavigationProvider>;
}
