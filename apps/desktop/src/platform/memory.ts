import { createDocumentTheme, type Platform } from "@duckbot/data";

/**
 * In-memory platform for tests and for `vp dev` in a plain browser (no Tauri). Nothing
 * persists: the token is lost on reload. Never ship this in the Tauri bundle.
 */
export function createMemoryPlatform(overrides: Partial<Platform> = {}): Platform {
  let token: string | null = null;
  const deepLinkHandlers = new Set<(url: string) => void>();
  return {
    kind: "desktop",
    tokens: {
      getToken: async () => token,
      setToken: async (t) => {
        token = t;
      },
      clearToken: async () => {
        token = null;
      },
    },
    notify: async () => {},
    openExternal: async () => {},
    onDeepLink: async (handler) => {
      deepLinkHandlers.add(handler);
      return () => deepLinkHandlers.delete(handler);
    },
    appInfo: async () => ({ version: "0.0.0-dev", apiBaseUrl: null }),
    launchAtLogin: null,
    onPauseAllRuns: async () => () => {},
    applyTheme: createDocumentTheme(),
    ...overrides,
  };
}
