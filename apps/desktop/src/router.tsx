import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { isTauri } from "./platform/tauri";
import { shouldRetryQuery, authProvidersOptions, useApiClient, usePlatform } from "@duckbot/data";
import { useQuery } from "@tanstack/react-query";
import * as features from "@duckbot/features";
import {
  DesktopFolderQuestion,
  DesktopAlerts,
  FeaturesRoot,
  browserStorage,
  type FeaturesConfig,
} from "@duckbot/features";
import { TanstackNavigation } from "@duckbot/features/tanstack";
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  type AnyRoute,
} from "@tanstack/react-router";
import { useMemo, type ReactNode } from "react";
import { ServerPicker } from "./server-picker";
import { DesktopEffects } from "./desktop-effects";
import { useDesktopContext } from "./desktop-context";

/**
 * SPA entry contract with `@duckbot/features` (no Desktop work per new screen):
 * features exports `appRoutes: ReadonlyArray<{ path: string; component: () => ReactNode }>`
 * with the same paths as `apps/web` (docs/architecture/routes.md). Desktop mounts each one
 * under a hash history, because the bundle is served from `tauri://localhost/index.html`.
 */
export interface FeatureRoute {
  path: string;
  /** A React function component without props (route params come from router hooks). */
  component: () => ReactNode;
}

export function featureRoutes(mod: unknown = features): readonly FeatureRoute[] {
  const routes = (mod as { appRoutes?: unknown }).appRoutes;
  if (!Array.isArray(routes)) return [];
  return routes.filter(
    (r): r is FeatureRoute =>
      typeof r === "object" &&
      r !== null &&
      typeof (r as FeatureRoute).path === "string" &&
      typeof (r as FeatureRoute).component === "function",
  );
}

/** Router root: shared navigation, `FeaturesRoot` (config + toasts), Desktop effects. */
function DesktopRoot() {
  const { socialProviders: configured, apiBaseUrl } = useDesktopContext();
  const api = useApiClient();
  const platform = usePlatform();
  const discovery = useQuery({
    ...authProvidersOptions(api, apiBaseUrl),
    enabled: configured.length === 0,
    retry: shouldRetryQuery,
    staleTime: 60_000,
  });
  const socialProviders = configured.length ? configured : (discovery.data ?? []);
  const config = useMemo<FeaturesConfig>(
    () => ({
      desktopSidebar: navigator.userAgent.includes("Macintosh") ? "macos" : "standard",
      socialProviders,
      storage: browserStorage,
      authServer: (disabled) => <ServerPicker disabled={disabled} current={apiBaseUrl} />,
      openWebAccount: (page) =>
        platform.openExternal(
          `${apiBaseUrl}/?settings=account&${page === "download" ? "data=download" : "show=sign-in"}`,
        ),
      setTitle: (title) => void (document.title = title),
    }),
    [socialProviders, platform, apiBaseUrl],
  );
  return (
    <TanstackNavigation>
      <FeaturesRoot config={config}>
        {(!isTauri() || getCurrentWebviewWindow().label === "main") && (
          <>
            <DesktopAlerts />
            <DesktopFolderQuestion />
          </>
        )}
        <DesktopEffects>
          <Outlet />
        </DesktopEffects>
      </FeaturesRoot>
    </TanstackNavigation>
  );
}

function NotFound() {
  const NotFoundRoute = features.RegistryOutlet;
  return <NotFoundRoute />;
}

export function buildRouteTree(routes: readonly FeatureRoute[]) {
  const rootRoute = createRootRoute({
    component: DesktopRoot,
    notFoundComponent: NotFound,
    errorComponent: ({ reset }) => (
      <features.StatusPage status={500} onRetry={reset} onHome={() => window.location.replace("#/")} />
    ),
  });
  const children: AnyRoute[] = routes.map((r) =>
    createRoute({ getParentRoute: () => rootRoute, path: r.path, component: r.component }),
  );
  return rootRoute.addChildren(children);
}

export function createDesktopRouter(routes: readonly FeatureRoute[] = featureRoutes()) {
  return createRouter({ routeTree: buildRouteTree(routes), history: createHashHistory() });
}
