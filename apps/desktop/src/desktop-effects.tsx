import {
  ApiError,
  useMe,
  answerNotificationAction,
  notificationActionMessage,
  queryKeys,
  useApiClient,
  usePlatform,
  type BridgePauseAllResult,
} from "@duckbot/data";
import { ErrorScreen, useNavigation } from "@duckbot/features";
import { toast } from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { KeychainError } from "./platform/bearer-auth";
import { Recovery, type RecoveryState } from "./recovery";
import { parseAuthCallback } from "./auth/desktop-oauth";
import { useDesktopContext } from "./desktop-context";

/** Fixed copy for the tray kill switch result (no server text, no Run ids). */
export function pauseAllMessage(result: Partial<BridgePauseAllResult> | undefined): string {
  const n = result?.stoppedRuns?.length ?? 0;
  const local = n === 0 ? "No Runs on this Desktop" : n === 1 ? "1 Run stopped" : `${n} Runs stopped`;
  if (result?.server === "ok") return `All Runs paused. ${local}.`;
  if (result?.server === "signed_out") return `${local}. Sign in to pause cloud Runs.`;
  if (result?.server === undefined) return "All Runs paused.";
  return `${local}. Could not reach Duck Bot to pause cloud Runs.`;
}

/**
 * Desktop-only effects inside the router root:
 * - `duckbot://auth/callback`: OAuth code exchange for a state this app opened, token to Keychain.
 * - Tray `Pause all Runs`: the Rust side stops local Runs and calls `POST /api/runs/pause-all`;
 *   the SPA refreshes Runs and shows the result.
 * - M8 notification buttons (`Approve` / `Deny`): the answer goes to the server ApprovalStore;
 *   a second answer gets `This was already answered.`
 */
export function DesktopEffects({ children }: { children: ReactNode }) {
  const platform = usePlatform();
  const api = useApiClient();
  const qc = useQueryClient();
  const nav = useNavigation();
  const { oauthStates, hasSession, clearSession } = useDesktopContext();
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
              error instanceof KeychainError
                ? "keychain"
                : error instanceof ApiError && [400, 401, 403].includes(error.status)
                  ? "expired"
                  : "cancelled",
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
        toast(pauseAllMessage(result as Partial<BridgePauseAllResult> | undefined));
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
            navRef.current.navigate("/desk");
            return;
          }
          const message = notificationActionMessage(result);
          if (message) toast(message);
          await qc.invalidateQueries({ queryKey: ["desk"] });
          await qc.invalidateQueries({ queryKey: ["bots", action.bot, "approvals"] });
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
  } else if (!me.data && (me.error || me.fetchStatus === "paused")) {
    if (me.error instanceof ApiError && me.error.status >= 500)
      return <ErrorScreen onRetry={() => void me.refetch()} />;
    const state = me.error instanceof KeychainError ? "keychain" : navigator.onLine ? "server" : "offline";
    return <Recovery state={state} retry={() => void me.refetch()} />;
  }
  return children;
}
