import { Button, Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle, Spinner } from "@duckbot/ui";
import {
  Component,
  createContext,
  useContext,
  useEffect,
  type ComponentType,
  type ErrorInfo,
  type ReactNode,
} from "react";
import { buildHref, matchPattern, useNavigation } from "../navigation";
import { useFeaturesConfig } from "./config";
import { homePath, safeRedirect, useSession } from "./session";

/**
 * One entry of the route registry. `path` uses `$name` params (TanStack style); Expo maps them to
 * `[name]`. `access`: `user` needs a session, `guest` sends signed-in Users home, `public` is open.
 */
export interface FeatureRoute {
  path: string;
  component: ComponentType;
  access?: "public" | "guest" | "user";
  /** Window title without the app name. Screens with data titles call `useDocumentTitle`. */
  title?: string;
}

const ParamsContext = createContext<Readonly<Record<string, string>>>({});

/** Params of the matched registry route (`/chat/$bot` → `{ bot }`). */
export function useRouteParams(): Readonly<Record<string, string>> {
  return useContext(ParamsContext);
}

export function useDocumentTitle(title: string | null | undefined) {
  const { setTitle } = useFeaturesConfig();
  useEffect(() => {
    if (title !== undefined && title !== null) setTitle?.(title ? `${title} · Duck Bot` : "Duck Bot");
  }, [setTitle, title]);
}

function CenterSpinner() {
  return (
    <Empty className="h-full min-h-svh">
      <Spinner />
    </Empty>
  );
}

function Redirect({ to }: { to: string }) {
  const nav = useNavigation();
  useEffect(() => nav.navigate(to, { replace: true }), [nav, to]);
  return <CenterSpinner />;
}

export function ErrorScreen({ onRetry }: { onRetry?: () => void }) {
  return (
    <Empty className="h-full min-h-svh">
      <EmptyHeader>
        <EmptyTitle>Something went wrong</EmptyTitle>
        <EmptyDescription>Try again in a moment.</EmptyDescription>
      </EmptyHeader>
      {onRetry ? (
        <EmptyContent>
          <Button variant="outline" onClick={onRetry}>
            Try again
          </Button>
        </EmptyContent>
      ) : null}
    </Empty>
  );
}

export function NotFoundScreen() {
  const nav = useNavigation();
  useDocumentTitle("Not found");
  return (
    <Empty className="h-full min-h-svh">
      <EmptyHeader>
        <EmptyTitle>Page not found</EmptyTitle>
        <EmptyDescription>This page doesn't exist.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" onClick={() => nav.navigate("/")}>
          Go home
        </Button>
      </EmptyContent>
    </Empty>
  );
}

class ErrorBoundary extends Component<{ children: ReactNode; resetKey: string }, { error: unknown }> {
  override state: { error: unknown } = { error: null };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  override componentDidCatch(_error: unknown, _info: ErrorInfo) {
    // Never log chat contents or Secret values: the error stays in state only.
  }
  override componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }
  override render() {
    if (this.state.error) return <ErrorScreen onRetry={() => this.setState({ error: null })} />;
    return this.props.children;
  }
}

function Guard({ route, children }: { route: FeatureRoute; children: ReactNode }) {
  const nav = useNavigation();
  const session = useSession();
  const access = route.access ?? "user";
  if (access === "public") return children;
  if (session.status === "loading") return <CenterSpinner />;
  if (session.status === "error") return <ErrorScreen onRetry={() => void session.refetch()} />;
  if (access === "user" && session.status === "guest") {
    const here =
      nav.pathname +
      (Object.keys(nav.search).length ? `?${new URLSearchParams(nav.search as Record<string, string>)}` : "");
    return <Redirect to={`/sign-in?redirect=${encodeURIComponent(here)}`} />;
  }
  if (access === "guest" && session.status === "user") {
    return <Redirect to={safeRedirect(nav.search["redirect"]) ?? homePath(session.me)} />;
  }
  return children;
}

/** Wraps one registry route: params, auth guard, error boundary, and window title. */
export function RouteFrame({ route }: { route: FeatureRoute }) {
  const nav = useNavigation();
  const params = matchPattern(route.path, nav.pathname) ?? {};
  useDocumentTitle(route.title);
  const Screen = route.component;
  return (
    <ParamsContext.Provider value={params}>
      <ErrorBoundary resetKey={nav.pathname}>
        <Guard route={route}>
          <Screen />
        </Guard>
      </ErrorBoundary>
    </ParamsContext.Provider>
  );
}

/** `/`: signed-in Users go to their Chief of Staff chat, guests to sign in. */
export function HomeRedirect() {
  const nav = useNavigation();
  const session = useSession();
  if (session.status === "loading") return <CenterSpinner />;
  if (session.status === "error") return <ErrorScreen onRetry={() => void session.refetch()} />;
  // Overlays live in the query (`/?settings=account`, `?panel=profile`): keep them on the way home.
  const keep = buildHref({ pathname: "", search: nav.search, hash: nav.hash });
  if (session.status === "user") return <Redirect to={`${homePath(session.me)}${keep}`} />;
  return <Redirect to={keep ? `/sign-in?redirect=${encodeURIComponent(`/${keep}`)}` : "/sign-in"} />;
}
