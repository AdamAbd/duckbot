import {
  NavigationProvider,
  buildHref,
  parseSearch,
  resolveHref,
  type Navigation,
  type SearchParams,
} from "@duckbot/features";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BackHandler } from "react-native";

/** Query keys that open an overlay on top of the current screen (routes.md "Overlays and Panels"). */
export const OVERLAY_KEYS = ["settings", "panel", "thread"] as const;

/**
 * Expo Router backing for the `@duckbot/features` navigation seam. One provider per stack screen,
 * built from that screen's *local* params, so screens below the top of the stack keep their own
 * path and do not re-render with the new route.
 *
 * - A new path pushes a screen (`replace` replaces it).
 * - Same path, other query (overlays `?settings=`, `?panel=`, `?thread=`): `setParams` on this
 *   screen, so the chat under the overlay keeps its socket and scroll.
 * - Expo Router has no hash: it lives in screen state (`?settings=account#notifications`).
 * - Android Back closes the open overlay before it leaves the screen.
 */
export function ExpoNavigation({ pathname, children }: { pathname: string; children: ReactNode }) {
  const local = useLocalSearchParams<Record<string, string | string[]>>();
  const [hash, setHash] = useState("");
  const search = useMemo(() => toSearch(local), [local]);
  const searchKey = JSON.stringify(search);
  const stateRef = useRef({ pathname, search, hash });
  stateRef.current = { pathname, search, hash };

  const value = useMemo<Navigation>(() => {
    const state = { pathname, search, hash };
    return {
      ...state,
      navigate(to, options) {
        const href = resolveHref(state, to);
        const target = splitHref(href);
        if (target.pathname === state.pathname) {
          // Same screen: change the query in place. Keys not in the target are removed.
          const patch: Record<string, string | undefined> = {};
          for (const key of Object.keys(state.search)) patch[key] = undefined;
          Object.assign(patch, target.search);
          setHash(target.hash);
          router.setParams(patch);
          return;
        }
        const next = buildHref({ pathname: target.pathname, search: target.search });
        if (options?.replace) router.replace(next as never);
        else router.push(next as never);
      },
      back() {
        if (router.canGoBack()) router.back();
        else router.replace("/");
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- searchKey stands for `search`
  }, [pathname, searchKey, hash]);

  // Android Back: close an overlay first (Settings sheet, Bot Panel, Thread Panel).
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      const open = OVERLAY_KEYS.filter((k) => k in stateRef.current.search);
      if (open.length === 0) return false;
      const patch: Record<string, string | undefined> = {};
      for (const key of Object.keys(stateRef.current.search)) patch[key] = undefined;
      // Keep unrelated filters (`/desk?bot=`); drop the overlay and its drill-in keys.
      for (const [key, v] of Object.entries(stateRef.current.search)) if (!isOverlayKey(key)) patch[key] = v;
      setHash("");
      router.setParams(patch);
      return true;
    });
    return () => sub.remove();
  }, []);

  return <NavigationProvider value={value}>{children}</NavigationProvider>;
}

/** Overlay keys and their drill-in keys (`provider`, `add`, `view`, `mode`, `export`, ...). */
const DRILL_KEYS = new Set(["provider", "add", "mcp", "review", "q", "pair", "view", "mode", "export"]);
function isOverlayKey(key: string): boolean {
  return (OVERLAY_KEYS as readonly string[]).includes(key) || DRILL_KEYS.has(key);
}

/** Local params minus the catch-all segment; arrays keep their first value. */
export function toSearch(params: Record<string, string | string[] | undefined>): SearchParams {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (key === "path" || value === undefined) continue;
    const v = Array.isArray(value) ? value[0] : value;
    if (v !== undefined) out[key] = v;
  }
  return out;
}

export function splitHref(href: string): { pathname: string; search: Record<string, string>; hash: string } {
  const hashAt = href.indexOf("#");
  const hash = hashAt >= 0 ? href.slice(hashAt + 1) : "";
  const noHash = hashAt >= 0 ? href.slice(0, hashAt) : href;
  const q = noHash.indexOf("?");
  const pathname = (q >= 0 ? noHash.slice(0, q) : noHash) || "/";
  return { pathname, search: { ...parseSearch(q >= 0 ? noHash.slice(q) : "") }, hash };
}
