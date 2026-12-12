import {
  answerNotificationAction,
  notificationActionMessage,
  queryKeys,
  useApiClient,
  usePlatform,
  type BridgePauseAllResult,
} from "@duckbot/data";
import { useNavigation } from "@duckbot/features";
import { toast } from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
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
export function DesktopEffects() {
  const platform = usePlatform();
  const api = useApiClient();
  const qc = useQueryClient();
  const nav = useNavigation();
  const { oauthStates } = useDesktopContext();
  const navRef = useRef(nav);
  navRef.current = nav;

  useEffect(() => {
    let alive = true;
    let off: (() => void) | null = null;
    void platform
      .onDeepLink((link) => {
        const callback = parseAuthCallback(link);
        if (!callback) return;
        if (!oauthStates.consume(callback.state)) {
          toast("This sign-in link is not from this app. Sign in again.");
          return;
        }
        if (callback.kind === "error") {
          toast("Sign-in did not finish. Try again.");
          return;
        }
        void api
          .desktopExchange(callback.code)
          .then(async () => {
            await qc.resetQueries({ queryKey: queryKeys.me });
            navRef.current.navigate("/", { replace: true });
          })
          .catch(() => toast("This sign-in code is not valid. Sign in again."));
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

  return null;
}
