import { createDocumentTheme, type NotificationAction, type Platform } from "@duckbot/data";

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
    // The E2E tests read the alerts and send the clicks of the system.
    notify: async (input) => void window.dispatchEvent(new CustomEvent("duckbot:notify", { detail: input })),
    onNotificationAction: async (handler) => {
      const onAction = (event: Event) => handler((event as CustomEvent<NotificationAction>).detail);
      window.addEventListener("duckbot:notification-action", onAction);
      return () => window.removeEventListener("duckbot:notification-action", onAction);
    },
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
