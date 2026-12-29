import { mustOpenApproval } from "@duckbot/domain";
import { ApiError, type ApiClient } from "./client";
import type { NotificationAction } from "./platform";

/**
 * M8: answer a native notification button. The decision goes to the server `ApprovalStore`
 * exactly like a Desk card: `POST /api/bots/:bot/approvals/:id`. The server accepts one answer;
 * a second answer (Desk, Web Push, another Desktop) is `409` and changes nothing.
 */
export type NotificationActionResult =
  | { status: "approved" | "denied" }
  | { status: "already-answered" }
  | { status: "open"; deskItemId: string }
  | { status: "not-an-approval" }
  | { status: "failed" };

/** The notification does not show the values of this Approval, so its `Approve` only opens it. */
export async function mustOpenFromNotification(
  api: Pick<ApiClient, "getDeskItem">,
  deskItemId: string,
): Promise<boolean> {
  return mustOpenApproval((await api.getDeskItem(deskItemId)).meta["toolName"]);
}

export async function answerNotificationAction(
  api: Pick<ApiClient, "getDeskItem" | "resolveApproval">,
  action: NotificationAction,
): Promise<NotificationActionResult> {
  if (action.action === "open") return { status: "open", deskItemId: action.deskItemId };
  try {
    const item = await api.getDeskItem(action.deskItemId);
    if (item.type !== "approval") return { status: "not-an-approval" };
    if (item.state !== "open") return { status: "already-answered" };
    // The notification does not show the values of this Approval: the User answers in Desk.
    if (action.action === "approve" && mustOpenApproval(item.meta["toolName"])) {
      return { status: "open", deskItemId: action.deskItemId };
    }
    const approvalId = item.meta["approvalId"] ?? item.refId;
    const approved = action.action === "approve";
    await api.resolveApproval(action.bot, approvalId, { approved });
    return { status: approved ? "approved" : "denied" };
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) return { status: "already-answered" };
    return { status: "failed" };
  }
}

/** Fixed copy for the toast after a notification button. */
export function notificationActionMessage(result: NotificationActionResult): string | null {
  switch (result.status) {
    case "approved":
      return "Approved.";
    case "denied":
      return "Denied.";
    case "already-answered":
      return "This was already answered.";
    case "failed":
      return "Couldn't send your answer. Open Desk and try again.";
    default:
      return null;
  }
}
