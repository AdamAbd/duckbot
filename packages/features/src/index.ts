/**
 * @duckbot/features: platform-neutral screens shared by web, Desktop (Tauri SPA), and mobile
 * (Expo). Screens get data only through @duckbot/data (never TanStack Start server functions),
 * platform APIs through `usePlatform()`, and navigation through `NavigationProvider`.
 * The TanStack Router adapter lives in `@duckbot/features/tanstack`.
 */

// Wave 3-F1: route registry, navigation seam, app shell, auth and chat.
export { appRoutes, featureRoutes, matchRoute, RegistryOutlet } from "./routes";
export * from "./navigation";
export { FeaturesRoot, useFeaturesConfig, type FeaturesConfig } from "./app/config";
export { DesktopFolderQuestion } from "./screens/computer/folder-question";
export { DesktopAlerts } from "./app/desktop-alerts";
export { browserStorage } from "./app/browser-storage";
export {
  RouteFrame,
  HomeRedirect,
  NotFoundScreen,
  ErrorScreen,
  useRouteParams,
  useDocumentTitle,
  type FeatureRoute,
} from "./app/route-frame";
export { useSession, homePath } from "./app/session";
export { AppPage, type AppPageProps } from "./app/app-page";
export { SignInScreen, SignUpScreen } from "./screens/auth/auth-screen";
export { ChatScreen } from "./screens/chat/chat-screen";

// Wave 3-F2: Settings Modal (lanes G, H) and Bot Panel (lane J).
export * from "./screens/settings";
export * from "./screens/bot";

// Wave 3-F3: Desk, Routines, Tasks (pages) and the Memory views for the Bot Panel.
export { DeskScreen } from "./screens/desk";
export { RoutinesScreen } from "./screens/routines";
export { TasksScreen } from "./screens/tasks";
export * from "./screens/memory";

// Wave 4-S (M3): Computers and Coding Agent screens. F1/F2 mount them (see screens/computer/index.ts).
export * from "./screens/computer";
export { AuthNotice, type AuthNoticeProps } from "./screens/auth/auth-notice";
export { DesktopSuccess } from "./screens/auth/desktop-success";
export { McpReturn } from "./screens/auth/mcp-return";
export { StatusPage } from "./app/status-page";
export { MobileServer } from "./screens/auth/mobile-server";
