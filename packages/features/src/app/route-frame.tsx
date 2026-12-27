import { StatusPage } from "./status-page";
import { Empty, Spinner } from "@duckbot/ui";
import {
  Component,
  Fragment,
  createContext,
  useContext,
  useEffect,
  type ComponentType,
  type ErrorInfo,
  type ReactNode,
} from "react";
import { buildHref, matchPattern, useNavigation } from "../navigation";
import { useStartPath } from "../screens/bots/contacts";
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

/**
 * False when the address is already the next page, and the router still shows this route. A redirect
 * from here would use the query of the next page, and would replace that page.
 */
const RouteMatchesAddressContext = createContext(true);

function Redirect({ to }: { to: string }) {
  const nav = useNavigation();
  const current = useContext(RouteMatchesAddressContext);
  useEffect(() => {
    if (current) nav.navigate(to, { replace: true });
  }, [nav, to, current]);
  return <CenterSpinner />;
}

/** `Go home` opens the Chief of Staff, not `/`: the last conversation can be the page that failed. */
function useGoHome() {
  const nav = useNavigation();
  const { me } = useSession();
  return () => nav.navigate(me ? homePath(me) : "/", { replace: true });
}

export function ErrorScreen({ onRetry }: { onRetry?: () => void }) {
  const goHome = useGoHome();
  useDocumentTitle("500 · Something went wrong");
  return <StatusPage status={500} onRetry={onRetry} onHome={goHome} />;
}

export function NotFoundScreen() {
  const goHome = useGoHome();
  useDocumentTitle("404 · Page not found");
  return <StatusPage status={404} onHome={goHome} />;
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
    return <Redirect to={safeRedirect(nav.search["redirect"]) ?? "/"} />;
  }
  // Another User gets new screens, never text from the screens of the User before.
  return <Fragment key={session.me?.user.id}>{children}</Fragment>;
}

/** Wraps one registry route: params, auth guard, error boundary, and window title. */
export function RouteFrame({ route }: { route: FeatureRoute }) {
  const nav = useNavigation();
  const match = matchPattern(route.path, nav.pathname);
  useDocumentTitle(route.title);
  const Screen = route.component;
  return (
    <ParamsContext.Provider value={match ?? {}}>
      <RouteMatchesAddressContext.Provider value={match !== null}>
        <ErrorBoundary resetKey={nav.pathname}>
          <Guard route={route}>
            <Screen />
          </Guard>
        </ErrorBoundary>
      </RouteMatchesAddressContext.Provider>
    </ParamsContext.Provider>
  );
}

/** Its own component, because only a signed-in User has lists to load. */
function OpenLastConversation({ keep }: { keep: string }) {
  const path = useStartPath();
  return path === null ? <CenterSpinner /> : <Redirect to={`${path}${keep}`} />;
}

/** `/`: signed-in Users go to their last conversation on this device, guests to sign in. */
export function HomeRedirect() {
  const nav = useNavigation();
  const session = useSession();
  if (session.status === "loading") return <CenterSpinner />;
  if (session.status === "error") return <ErrorScreen onRetry={() => void session.refetch()} />;
  // Overlays live in the query (`/?settings=account`, `?panel=profile`): keep them on the way home.
  const keep = buildHref({ pathname: "", search: nav.search, hash: nav.hash });
  if (session.status === "user") return <OpenLastConversation keep={keep} />;
  return <Redirect to={keep ? `/sign-in?redirect=${encodeURIComponent(`/${keep}`)}` : "/sign-in"} />;
}
