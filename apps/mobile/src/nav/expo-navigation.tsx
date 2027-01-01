import { QueryScreen } from "@duckbot/data";
import {
  NavigationProvider,
  buildHref,
  createGuards,
  parseSearch,
  resolveHref,
  settingsParamNames,
  type Navigation,
  type SearchParams,
} from "@duckbot/features";
import { router, useNavigation, useFocusEffect, useIsFocused, useLocalSearchParams } from "expo-router";
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { BackHandler } from "react-native";

import { backPatch } from "./back";

/**
 * Expo Router backing for the `@duckbot/features` navigation seam. One provider per stack screen,
 * built from that screen's *local* params, so screens below the top of the stack keep their own
 * path and do not re-render with the new route.
 *
 * - A new path pushes a screen (`replace` replaces it).
 * - Same path, other query (overlays `?settings=`, `?panel=`, `?thread=`): `setParams` on this
 *   screen, so the chat under the overlay keeps its socket and scroll.
 * - Expo Router keeps the hash in the parameter `#` (`?settings=account#notifications`).
 * - Android Back closes the open overlay before it leaves the screen.
 * - A page with text that is not saved asks before each of these changes (`guard`).
 */
export function ExpoNavigation({ pathname, children }: { pathname: string; children: ReactNode }) {
  const navigation = useNavigation();
  const enterLandscape = useCallback(() => {
    navigation.setOptions({ orientation: "landscape" });
    return () => navigation.setOptions({ orientation: "portrait" });
  }, [navigation]);
  const focused = useIsFocused();
  const local = useLocalSearchParams<Record<string, string | string[]>>();
  const hash = first(local[HASH]) ?? "";
  const search = useMemo(() => toSearch(local), [local]);
  const searchKey = JSON.stringify(search);
  const stateRef = useRef({ focused, search });
  stateRef.current = { focused, search };
  const [guards] = useState(createGuards);

  const value = useMemo<Navigation>(() => {
    const state = { pathname, search, hash, focused };
    return {
      ...state,
      navigate(to, options) {
        // A session update can trigger a redirect on a screen below the active screen.
        if (!focused || !stateRef.current.focused) return;
        const href = resolveHref(state, to);
        const target = splitHref(href);
        if (target.pathname === state.pathname) {
          // Same screen: change the query in place. Keys not in the target are removed.
          const patch: Record<string, string | undefined> = { [HASH]: target.hash || undefined };
          for (const key of Object.keys(state.search)) patch[key] = undefined;
          Object.assign(patch, target.search);
          guards.run(target, () => router.setParams(patch));
          return;
        }
        const next = buildHref({ pathname: target.pathname, search: target.search, hash: target.hash });
        guards.run(target, () => {
          if (options?.replace) router.replace(next as never);
          else router.push(next as never);
        });
      },
      back() {
        if (!focused || !stateRef.current.focused) return;
        guards.run({ pathname: "", search: {} }, () => {
          if (router.canGoBack()) router.back();
          else router.replace("/");
        });
      },
      guard: guards.guard,
      enterLandscape,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- searchKey stands for `search`
  }, [pathname, searchKey, hash, focused, guards, enterLandscape]);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        const patch = backPatch(stateRef.current.search, settingsParamNames());
        if (!patch) return false;
        const { search: now } = stateRef.current;
        const next = Object.fromEntries(Object.entries(now).filter(([key]) => !(key in patch)));
        guards.run({ pathname, search: next }, () => router.setParams({ ...patch, [HASH]: undefined }));
        return true;
      });
      return () => sub.remove();
    }, [guards, pathname]),
  );

  return (
    <QueryScreen value={focused}>
      <NavigationProvider value={value}>{children}</NavigationProvider>
    </QueryScreen>
  );
}

const HASH = "#";
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** Local params minus the catch-all segment and the hash; arrays keep their first value. */
export function toSearch(params: Record<string, string | string[] | undefined>): SearchParams {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (key === "path" || key === HASH) continue;
    const v = first(value);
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
