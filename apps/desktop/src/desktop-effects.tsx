import {
  ApiError,
  useMe,
  answerNotificationAction,
  notificationActionMessage,
  parseMcpAppCallback,
  queryKeys,
  stoppedUntil,
  useApiClient,
  usePlatform,
} from "@duckbot/data";
import { showPauseResult, useNavigation, type PauseResult } from "@duckbot/features";
import { toast } from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { KeychainError } from "./platform/bearer-auth";
import { ServerPicker } from "./server-picker";
import { Recovery, type RecoveryState } from "./recovery";
import { parseAuthCallback } from "./auth/desktop-oauth";
import { useDesktopContext } from "./desktop-context";

/** The account did not load, or the server did not finish the sign-in. */
function loadFailure(error: unknown): RecoveryState {
  if (error instanceof KeychainError) return "keychain";
  return navigator.onLine ? "server" : "offline";
}

/**
 * Desktop-only effects inside the router root:
 * - `duckbot://auth/callback`: OAuth code exchange for a state this app opened, token to Keychain.
 * - `duckbot://mcp/callback`: the end of a sign-in to an MCP server, sent with the session of this app.
 * - Tray `Pause all Runs`: the Rust side stops local Runs and calls `POST /api/runs/pause-all`;
 *   the SPA refreshes Runs and shows the result.
 * - M8 notification button (`Approve`): the answer goes to the server ApprovalStore;
 *   a second answer gets `This was already answered.`
 * - A click on a notification only opens its item: `/desk?item=<id>`.
 */
export function DesktopEffects({ children }: { children: ReactNode }) {
  const platform = usePlatform();
  const api = useApiClient();
  const qc = useQueryClient();
  const nav = useNavigation();
  const { apiBaseUrl, oauthStates, hasSession, clearSession } = useDesktopContext();
  const me = useMe();
  const [failure, setFailure] = useState<RecoveryState>();
  const [dismissed, setDismissed] = useState(false);
  const navRef = useRef(nav);
  navRef.current = nav;

  useEffect(() => {
    let alive = true;
    let off: (() => void) | null = null;
    void platform
      .onDeepLink((link) => {
        // The page `Add custom MCP` shows the result. The server knows which session started the sign-in.
        const signIn = parseMcpAppCallback(link);
        if (signIn) {
          if (!alive || !oauthStates.consumeMcp(signIn.state)) return;
          void api
            .finishMcpSignIn(signIn)
            .then(() => qc.invalidateQueries({ queryKey: queryKeys.mcp }))
            .catch((error: unknown) =>
              toast.error(error instanceof ApiError ? error.message : "Could not finish the sign-in. Try again."),
            );
          return;
        }
        const callback = parseAuthCallback(link);
        if (!callback || qc.getQueryData(queryKeys.me)) return;
        if (!oauthStates.consume(callback.state)) {
          setFailure("expired");
          return;
        }
        if (callback.kind === "error") {
          setFailure("cancelled");
          return;
        }
        void api
          .desktopExchange(callback.code)
          .then(async () => {
            setFailure(undefined);
            // The shared guest guard restores the requested route after the session refresh.
            await qc.resetQueries({ queryKey: queryKeys.me });
          })
          .catch((error: unknown) =>
            setFailure(
              error instanceof ApiError && [400, 401, 403].includes(error.status) ? "expired" : loadFailure(error),
            ),
          );
      })
      .then((u) => (alive ? (off = u) : u()));
    return () => {
      alive = false;
      off?.();
    };
  }, [platform, api, qc, oauthStates]);

  useEffect(() => {
    let alive = true;
    let off: (() => void) | null = null;
    void platform
      .onPauseAllRuns((result?: unknown) => {
        showPauseResult(result as PauseResult | undefined);
        void qc.invalidateQueries({ predicate: (q) => q.queryKey.includes("coding-runs") });
        void qc.invalidateQueries({ queryKey: queryKeys.computers });
      })
      .then((u) => (alive ? (off = u) : u()));
    return () => {
      alive = false;
      off?.();
    };
  }, [platform, qc]);

  useEffect(() => {
    if (!platform.onNotificationAction) return;
    let alive = true;
    let off: (() => void) | null = null;
    void platform
      .onNotificationAction((action) => {
        void answerNotificationAction(api, action).then(async (result) => {
          if (result.status === "open") {
            navRef.current.navigate(`/desk?item=${encodeURIComponent(result.deskItemId)}`);
            return;
          }
          const message = notificationActionMessage(result);
          if (message) toast(message);
          await qc.invalidateQueries({ queryKey: queryKeys.allDesk });
          await qc.invalidateQueries({ queryKey: queryKeys.allApprovals(action.bot) });
        });
      })
      .then((u) => (alive ? (off = u) : u()));
    return () => {
      alive = false;
      off?.();
    };
  }, [platform, api, qc]);

  useEffect(() => {
    // Prevent WebKitGTK (Linux) and WKWebView (macOS) from navigating to `file:///...`
    // when a file is dropped outside the chat `<main>` drop zone (sidebar, titlebar, sign-in).
    const preventFileNavigation = (event: DragEvent) => {
      event.preventDefault();
    };
    window.addEventListener("dragover", preventFileNavigation);
    window.addEventListener("drop", preventFileNavigation);
    return () => {
      window.removeEventListener("dragover", preventFileNavigation);
      window.removeEventListener("drop", preventFileNavigation);
    };
  }, []);

  if (failure && !me.data) return <Recovery state={failure} retry={() => setFailure(undefined)} />;
  if (me.error instanceof ApiError && me.error.status === 401) {
    if (!dismissed && hasSession())
      return (
        <Recovery
          state="session"
          retry={() => {
            void clearSession()
              .catch(() => {})
              .finally(() => {
                qc.clear();
                setDismissed(true);
              });
          }}
        />
      );
  } else if (stoppedUntil(me.error)) {
    // Each route shows `Keep your account?`.
    return children;
  } else if (!me.data && (me.error || me.fetchStatus === "paused")) {
    return (
      <>
        <Recovery state={loadFailure(me.error)} retry={() => void me.refetch()} />
        <div className="fixed top-8 right-8 z-10 flex w-1/2">
          <ServerPicker current={apiBaseUrl} disabled={false} />
        </div>
      </>
    );
  }
  return children;
}
