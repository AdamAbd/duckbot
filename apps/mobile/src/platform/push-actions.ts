import { ApiError, type ApiClient } from "@duckbot/data";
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
 */
export async function answerFromPush(api: ApiClient, action: PushAction): Promise<"done" | "stale" | "skipped"> {
  const { bot, approvalId } = action.data;
  if (action.action === "open" || !bot || !approvalId) return "skipped";
  try {
    await api.resolveApproval(bot, approvalId, { approved: action.action === "approve" });
    return "done";
  } catch (error) {
    if (error instanceof ApiError && (error.status === 409 || error.status === 404)) return "stale";
    throw error;
  }
}
