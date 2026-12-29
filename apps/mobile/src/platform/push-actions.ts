import { ApiError, mustOpenFromNotification, type ApiClient } from "@duckbot/data";
import type { PushAction } from "./push";

/** Same-app path only (no open redirects from a push payload). */
export function pushTarget(data: PushAction["data"]): string {
  const url = data.url;
  if (data.deskItemId && (!url || url === "/desk")) return `/desk?item=${encodeURIComponent(data.deskItemId)}`;
  if (url && url.startsWith("/") && !url.startsWith("//") && !url.includes("\\")) return url;

  if (data.approvalId) return "/desk?type=approval";
  return "/desk";
}

/**
 * Inline Approve / Deny from a notification. Calls the approval route; the server ApprovalStore
 * decides. A second answer (`409`) or an expired Approval only shows a short toast.
 * `open`: an earlier notification has `Approve`, but the User must read the request first.
 */
export async function answerFromPush(
  api: ApiClient,
  action: PushAction,
): Promise<"done" | "stale" | "skipped" | "open"> {
  const { bot, approvalId, deskItemId } = action.data;
  if (action.action === "open" || !bot || !approvalId) return "skipped";
  try {
    if (action.action === "approve" && (!deskItemId || (await mustOpenFromNotification(api, deskItemId))))
      return "open";
    await api.resolveApproval(bot, approvalId, { approved: action.action === "approve" });
    return "done";
  } catch (error) {
    if (error instanceof ApiError && (error.status === 409 || error.status === 404)) return "stale";
    throw error;
  }
}
