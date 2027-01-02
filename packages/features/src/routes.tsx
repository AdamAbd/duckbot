import { isSignedOut } from "@duckbot/data";
import { useSession } from "./app/session";
import { PLATFORM } from "@duckbot/ui";
import { ChatListScreen } from "./app/app-page";
import type { ComponentType } from "react";
import { ErrorScreen, HomeRedirect, NotFoundScreen, RouteFrame, type FeatureRoute } from "./app/route-frame";
import { matchPattern, useNavigation } from "./navigation";
import { adminRoutes } from "./screens/admin";
import { SignInScreen, SignUpScreen } from "./screens/auth/auth-screen";
import { OwnerSetupScreen } from "./screens/auth/owner-setup-screen";
import { ResetPasswordScreen } from "./screens/auth/reset-password-screen";
import { ChatScreen } from "./screens/chat/chat-screen";
import { routes as botsRoutes } from "./screens/bots";
import { SharedBotPage } from "./screens/bots/shared";
import { routes as channelsRoutes } from "./screens/channels";
import { routes as controlPlaneRoutes } from "./screens/control-plane";
import { routes as deskRoutes } from "./screens/desk";
import { routes as groupsRoutes } from "./screens/groups";
import { routes as memoryRoutes } from "./screens/memory";
import { routes as routinesRoutes } from "./screens/routines";
import { routes as tasksRoutes } from "./screens/tasks";

/**
 * Canonical route registry (docs/architecture/routes.md). Every app mounts the same list:
 * web (`apps/web/src/routes/$.tsx` via `RegistryOutlet`), Desktop (hash router, one route per
 * path), Expo (`app/[...path].tsx`). Paths use `$name` params. Overlays (`?settings`, `?panel`)
 * are query params handled inside `AppPage`, not routes.
 *
 * Wave 3-F3 appends its areas here, one line each (`...deskRoutes`).
 */
export const featureRoutes: ReadonlyArray<FeatureRoute> = [
  { path: "/", access: "public", component: HomeRedirect },
  { path: "/500", access: "public", component: (PLATFORM as string) === "native" ? MobileServerError : ErrorScreen },
  { path: "/sign-in", access: "guest", title: "Sign in", component: SignInScreen },
  { path: "/sign-up", access: "guest", title: "Sign up", component: SignUpScreen },
  // The guard shows `Keep your account?` on each route. An account that is not in deletion goes home.
  { path: "/keep-account", access: "public", component: HomeRedirect },
  // Also for a signed-in User: the link in the email must open.
  { path: "/setup", access: "public", title: "Set up your server", component: OwnerSetupScreen },
  { path: "/reset-password", access: "public", title: "Reset password", component: ResetPasswordScreen },
  { path: "/chat", access: "user", component: (PLATFORM as string) === "native" ? ChatListScreen : HomeRedirect },
  { path: "/chat/$bot", access: "user", component: ChatScreen },
  ...adminRoutes,
  ...deskRoutes,
  ...routinesRoutes,
  ...tasksRoutes,
  ...memoryRoutes,
  ...botsRoutes,
  { path: "/share/$id", access: "user", component: SharedBotPage },
  ...groupsRoutes,
  ...channelsRoutes,
  ...controlPlaneRoutes,
];

/** A direct /500 link has no failed screen to reset. Check the session before returning home. */
function MobileServerError() {
  const nav = useNavigation();
  const { refetch } = useSession();
  async function retry() {
    const result = await refetch();
    if (result.isSuccess || isSignedOut(result.error)) {
      nav.navigate("/", { replace: true });
    }
  }
  return <ErrorScreen onRetry={retry} />;
}

function frame(route: FeatureRoute): ComponentType {
  const Framed = () => <RouteFrame route={route} />;
  Framed.displayName = `Route(${route.path})`;
  return Framed;
}

/** `{ path, component }` pairs: the component already holds the guard, params and error boundary. */
export const appRoutes: ReadonlyArray<{ path: string; component: ComponentType }> = featureRoutes.map((r) => ({
  path: r.path,
  component: frame(r),
}));

/** Match the current path against the registry (most specific first: static before params). */
export function matchRoute(pathname: string): { path: string; component: ComponentType } | null {
  const ranked = [...appRoutes].sort((a, b) => a.path.split("$").length - b.path.split("$").length);
  return ranked.find((r) => matchPattern(r.path, pathname) !== null) ?? null;
}

/** Renders the matched registry route, or Not found. For routers with one catch-all route. */
export function RegistryOutlet() {
  const nav = useNavigation();
  const route = matchRoute(nav.pathname);
  if (!route) return <RouteFrame route={{ path: "*", access: "public", component: NotFoundScreen }} />;
  const Screen = route.component;
  return <Screen />;
}
