import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";

/**
 * Navigation seam. Screens never import a router. Each app backs this with its own router:
 * web and Desktop use `TanstackNavigation` (`@duckbot/features/tanstack`), Expo uses Expo Router.
 * Paths follow docs/architecture/routes.md. Route patterns use `$name` for params.
 */

export type SearchParams = Readonly<Record<string, string>>;

export interface NavigateTarget {
  /** Default: the current path. */
  pathname?: string;
  /** Replaces the whole query. `undefined` values are dropped. */
  search?: Record<string, string | undefined>;
  hash?: string;
}

export interface NavigationState {
  pathname: string;
  /** Query parameters as strings (`?settings=account`). */
  search: SearchParams;
  /** Without `#`. */
  hash: string;
  /** False: another screen of the mobile stack is on top of this one. */
  focused?: boolean;
}

/** Answers false to stay on the current address. */
export type LeaveGuard = (next: Pick<NavigationState, "pathname" | "search">) => Promise<boolean>;

export interface Navigation extends NavigationState {
  navigate(to: string | NavigateTarget, options?: { replace?: boolean }): void;
  back(): void;
  /** Use landscape until the Run output closes. */
  enterLandscape?: () => () => void;
  /** Asks `ask` before each change of the address, also for Back of the browser and Android. Returns its end. */
  guard?: ((ask: LeaveGuard) => () => void) | undefined;
}

/** `guard` for a router that cannot block. `run` starts the change after each guard agrees. */
export function createGuards() {
  const guards = new Set<LeaveGuard>();
  return {
    guard: (ask: LeaveGuard) => {
      guards.add(ask);
      return () => void guards.delete(ask);
    },
    run(next: Parameters<LeaveGuard>[0], change: () => void) {
      if (guards.size === 0) return change();
      void (async () => {
        for (const ask of guards) if (!(await ask(next))) return;
        change();
      })();
    },
  };
}

const NavigationContext = createContext<Navigation | null>(null);

export function NavigationProvider({ value, children }: { value: Navigation; children: ReactNode }) {
  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>;
}

export function useNavigation(): Navigation {
  const nav = useContext(NavigationContext);
  if (!nav) throw new Error("useNavigation needs <NavigationProvider> (see @duckbot/features/tanstack)");
  return nav;
}

export function useLandscape() {
  const enter = useContext(NavigationContext)?.enterLandscape;
  useEffect(() => enter?.(), [enter]);
}

/** The Settings Modal is open. False without a provider: the root of an app can be above it. */
export function useSettingsOpen(): boolean {
  return useContext(NavigationContext)?.search["settings"] !== undefined;
}

/** Build `pathname?query#hash`. Keys keep insertion order; empty values become `?key`. */
export function buildHref(target: NavigateTarget & { pathname: string }): string {
  const parts = Object.entries(target.search ?? {}).filter((e): e is [string, string] => e[1] !== undefined);
  const query = parts.map(([k, v]) =>
    v === "" ? encodeURIComponent(k) : `${encodeURIComponent(k)}=${encodeURIComponent(v)}`,
  );
  return `${target.pathname}${query.length > 0 ? `?${query.join("&")}` : ""}${target.hash ? `#${target.hash}` : ""}`;
}

export function parseSearch(searchStr: string): SearchParams {
  const out: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(searchStr.startsWith("?") ? searchStr.slice(1) : searchStr)) out[k] = v;
  return out;
}

/** Resolve a target against the current state into an href. */
export function resolveHref(current: NavigationState, to: string | NavigateTarget): string {
  if (typeof to === "string") return to;
  return buildHref({
    pathname: to.pathname ?? current.pathname,
    search: to.search ?? {},
    ...(to.hash !== undefined ? { hash: to.hash } : {}),
  });
}

/** Keep the path, change some query keys (`undefined` removes a key). Overlays use this. */
export function useSearchUpdater() {
  const nav = useNavigation();
  return useMemo(
    () => (patch: Record<string, string | undefined>, options?: { replace?: boolean; hash?: string }) => {
      const search: Record<string, string | undefined> = { ...nav.search, ...patch };
      nav.navigate({ pathname: nav.pathname, search, ...(options?.hash ? { hash: options.hash } : {}) }, options);
    },
    [nav],
  );
}

/** Match a `/chat/$bot` style pattern. Returns params or null. `$` alone is a splat. */
export function matchPattern(pattern: string, pathname: string): Record<string, string> | null {
  const want = pattern.split("/").filter(Boolean);
  const have = pathname.split("/").filter(Boolean);
  const params: Record<string, string> = {};
  for (let i = 0; i < Math.max(want.length, have.length); i++) {
    const seg = want[i];
    const part = have[i];
    if (seg === "$") {
      params["_splat"] = have.slice(i).join("/");
      return params;
    }
    if (seg === undefined || part === undefined) return null;
    if (seg.startsWith("$")) {
      try {
        params[seg.slice(1)] = decodeURIComponent(part);
      } catch {
        return null;
      }
    } else if (seg !== part) return null;
  }
  return params;
}
