import {
  ApiClientProvider,
  PlatformProvider,
  createApiClient,
  shouldRetryQuery,
  useWindowFocus,
  type Platform,
} from "@duckbot/data";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";
import { DESKTOP_AUTH_START_PATH, OAuthStates } from "./auth/desktop-oauth";
import { DesktopContextProvider, type SocialProvider } from "./desktop-context";
import { createBearerAuth } from "./platform";
import { createDesktopRouter } from "./router";

/** Dev flag: `VITE_DUCKBOT_BRIDGE_DEBUG=1` adds the temporary Bridge debug panel (never in the default build). */
const BridgeDebugPanel =
  import.meta.env.VITE_DUCKBOT_BRIDGE_DEBUG === "1"
    ? lazy(() => import("./bridge-debug/bridge-debug-panel").then((m) => ({ default: m.BridgeDebugPanel })))
    : null;

/**
 * Test flag: `VITE_DUCKBOT_FAKE_OAUTH=1` sends every social sign-in to the dev server's fake OAuth
 * provider (`DESKTOP_FAKE_OAUTH_URL`). Only for the local round-trip proof; never in the default build.
 */
const FAKE_OAUTH = import.meta.env.VITE_DUCKBOT_FAKE_OAUTH === "1";

function toFakeProvider(link: string): string {
  const url = new URL(link);
  if (url.pathname === DESKTOP_AUTH_START_PATH) url.searchParams.set("provider", "fake");
  return url.toString();
}

export interface AppProps {
  platform: Platform;
  apiBaseUrl: string;
  socialProviders: SocialProvider[];
}

/**
 * Desktop root, same providers as web (`apps/web/src/providers.tsx`): Query, API client (bearer
 * token from the Keychain), Platform (Tauri, with `bridge`), then the router. The router root adds
 * navigation, `FeaturesRoot`, and the Desktop effects (deep links, tray kill switch).
 */
export function App({ platform, apiBaseUrl, socialProviders }: AppProps) {
  useWindowFocus();
  const [state] = useState(() => {
    if (!platform.tokens) throw new Error("Desktop needs a token store");
    const oauthStates = new OAuthStates(apiBaseUrl);
    // The sign-in screen opens the OAuth start URL; remember its state for the deep link.
    const desktopPlatform: Platform = {
      ...platform,
      apiOrigin: apiBaseUrl,
      openExternal: async (url, purpose) => {
        if (purpose === "mcp") {
          const state = oauthStates.rememberMcp(url);
          if (!state) throw new Error("This sign-in does not belong to this server.");
          try {
            await platform.openExternal(url);
          } catch (error) {
            oauthStates.consumeMcp(state);
            throw error;
          }
          return;
        }
        const target = FAKE_OAUTH ? toFakeProvider(url) : url;
        oauthStates.remember(target);
        await platform.openExternal(target);
      },
    };
    const auth = createBearerAuth(platform.tokens);
    const api = createApiClient({
      baseUrl: apiBaseUrl,
      auth,
      fetch: async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input);
        if (url.origin !== apiBaseUrl) throw new Error("Unexpected server");
        return fetch(input, { ...init, redirect: "error" });
      },
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { staleTime: 5_000, refetchOnWindowFocus: false, retry: shouldRetryQuery } },
    });
    return {
      api,
      platform: desktopPlatform,
      queryClient,
      router: createDesktopRouter(),
      context: {
        apiBaseUrl,
        socialProviders,
        oauthStates,
        hasSession: auth.hasSession,
        clearSession: () => Promise.resolve(auth.onToken(null)),
      },
    };
  });

  return (
    <QueryClientProvider client={state.queryClient}>
      <ApiClientProvider client={state.api}>
        <PlatformProvider platform={state.platform}>
          <DesktopContextProvider value={state.context}>
            <RouterProvider router={state.router} />
            {BridgeDebugPanel ? (
              <Suspense fallback={null}>
                <BridgeDebugPanel />
              </Suspense>
            ) : null}
          </DesktopContextProvider>
        </PlatformProvider>
      </ApiClientProvider>
    </QueryClientProvider>
  );
}
