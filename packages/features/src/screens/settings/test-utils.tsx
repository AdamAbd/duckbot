import { ApiClientProvider, PlatformProvider, createBrowserPlatform, type ApiClient } from "@duckbot/data";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
import { vi } from "vite-plus/test";
import { useSession } from "../../app/session";
import type { UiStorage } from "../../app/user-text";
import { createGuards } from "../../navigation";
import { OverlayNavigationProvider, applyParams, type OverlayNavigation } from "./navigation";

/** In-memory navigation for tests. `hrefRef.current` shows the current URL. */
export function MemoryNavigation({
  initial,
  hrefRef,
  children,
}: {
  initial: string;
  hrefRef?: { current: string };
  children: ReactNode;
}) {
  const [href, setHrefNow] = useState(initial);
  const [guards] = useState(createGuards);
  if (hrefRef) hrefRef.current = href;
  const value = useMemo<OverlayNavigation>(() => {
    const url = new URL(href, "http://test");
    const setHref = (to: string) => {
      const next = new URL(to, "http://test");
      guards.run({ pathname: next.pathname, search: Object.fromEntries(next.searchParams) }, () => setHrefNow(to));
    };
    return {
      guard: guards.guard,
      pathname: url.pathname,
      search: url.searchParams,
      hash: url.hash.replace(/^#/, ""),
      setParams(update, options = {}) {
        const hash = options.hash === undefined ? url.hash : options.hash ? `#${options.hash}` : "";
        setHref(`${url.pathname}${applyParams(url.search, update)}${hash}`);
      },
      navigate: (to) => setHref(to),
    };
  }, [href, guards]);
  return <OverlayNavigationProvider value={value}>{children}</OverlayNavigationProvider>;
}

/** Fake client: every method rejects unless the test supplies it. */
export function fakeClient(methods: Partial<Record<keyof ApiClient, (...args: never[]) => unknown>>): ApiClient {
  return new Proxy({} as ApiClient, {
    get(_t, prop: string) {
      const fn = (methods as Record<string, unknown>)[prop];
      if (fn) return fn;
      return vi.fn(() => Promise.reject(new Error(`unexpected call: ${prop}`)));
    },
  });
}

export function Providers({ client, children }: { client: ApiClient; children: ReactNode }) {
  const [qc] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }),
  );
  return (
    <QueryClientProvider client={qc}>
      <ApiClientProvider client={client}>
        <PlatformProvider platform={createBrowserPlatform()}>{children}</PlatformProvider>
      </ApiClientProvider>
    </QueryClientProvider>
  );
}

/** Dialogs, menus and lists need these in jsdom. */
export function stubDom(): void {
  document.elementFromPoint ??= () => null;
  const proto = window.HTMLElement.prototype as unknown as Record<string, unknown>;
  proto["hasPointerCapture"] ??= () => false;
  proto["releasePointerCapture"] ??= () => {};
  proto["scrollIntoView"] ??= () => {};
  window.matchMedia ??= (() => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  (globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

export const NOW = "2026-12-11T09:00:00.000Z";

export const BOT = {
  id: "bot_1",
  slug: "chief-of-staff",
  name: "Chief of Staff",
  role: "chief-of-staff" as const,
  description: "Keep my week clear.",
  status: "active" as const,
  createdAt: NOW,
};

export const USER = {
  id: "u_1",
  name: "Alex Adams",
  email: "alex@example.com",
  timezone: "Asia/Jakarta",
  sendWith: "enter" as const,
  advancedMode: false,
  createdAt: NOW,
};

/** Renders the children after the session loads, as the route guard does. */
export function Signed({ children }: { children: ReactNode }) {
  return useSession().me ? children : null;
}

/** App storage over a `Map`. Give one `Map` to more windows to test more tabs of one browser. */
export function fakeStorage(values = new Map<string, string>()): UiStorage {
  return {
    get: (key) => values.get(key) ?? null,
    set: (key, value) => {
      if (value === "") values.delete(key);
      else values.set(key, value);
    },
    keys: () => [...values.keys()],
  };
}
