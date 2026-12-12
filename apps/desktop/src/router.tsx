import * as features from "@duckbot/features";
import { FeaturesRoot, type FeaturesConfig } from "@duckbot/features";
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

const storage: NonNullable<FeaturesConfig["storage"]> = {
  get: (key) => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key, value) => {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // UI memory only.
    }
  },
};

/** Router root: shared navigation, `FeaturesRoot` (config + toasts), Desktop effects. */
function DesktopRoot() {
  const { socialProviders } = useDesktopContext();
  const config = useMemo<FeaturesConfig>(
    () => ({ socialProviders, storage, setTitle: (title) => void (document.title = title) }),
    [socialProviders],
  );
  return (
    <TanstackNavigation>
      <FeaturesRoot config={config}>
        <DesktopEffects />
        <Outlet />
      </FeaturesRoot>
    </TanstackNavigation>
  );
}

function NotFound() {
  const NotFoundRoute = features.RegistryOutlet;
  return <NotFoundRoute />;
}

export function buildRouteTree(routes: readonly FeatureRoute[]) {
  const rootRoute = createRootRoute({ component: DesktopRoot, notFoundComponent: NotFound });
  const children: AnyRoute[] = routes.map((r) =>
    createRoute({ getParentRoute: () => rootRoute, path: r.path, component: r.component }),
  );
  return rootRoute.addChildren(children);
}

export function createDesktopRouter(routes: readonly FeatureRoute[] = featureRoutes()) {
  return createRouter({ routeTree: buildRouteTree(routes), history: createHashHistory() });
}
