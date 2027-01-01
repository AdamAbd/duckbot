import type { DeskItem, PutDeskItemInput } from "@duckbot/domain";
import type { ApprovalStore } from "./approval-store";

/**
 * Desk copy of each Approval. `ApprovalStore` decides; Desk only follows it. `sync()` reads the saved
 * status and repeats it on Desk, so it is safe to call again. The store keeps what Desk has: a failure
 * tries again with an alarm, and a restart with the next start of the Bot.
 */

export interface ApprovalDeskPorts {
  botId: string;
  store(): ApprovalStore;
  hub(): Promise<{
    putDeskItem(input: PutDeskItemInput): Promise<unknown>;
    setDeskItemState(type: "approval", refId: string, state: DeskItem["state"]): Promise<void>;
  }>;
  /** True while a Surface shows the chat of this Bot. The User sees the card there, so no push. */
  chatOpen(): boolean;
}

export class ApprovalDesk {
  constructor(private readonly ports: ApprovalDeskPorts) {}

  async sync(approvalId: string): Promise<void> {
    const store = this.ports.store();
    const approval = store.get(approvalId);
    const row = store.getRow(approvalId);
    if (!approval || !row || row.deskStatus === approval.status) return;
    const hub = await this.ports.hub();
    if (approval.status === "pending") {
      await hub.putDeskItem({
        type: "approval",
        botId: this.ports.botId,
        refId: approvalId,
        title: approval.summary.slice(0, 200) || "A Bot needs your approval",
        body: "Approve or deny within 24 hours.",
        state: "open",
        meta: {
          source: approval.toolName === "coding_agent" ? "Coding Agent" : row.background ? "Inbox" : "Chat",
          waitingSince: approval.createdAt,
          expiresAt: approval.expiresAt,
          threadId: approval.threadId ?? "",
          toolName: approval.toolName,
        },
        notify: row.background || !this.ports.chatOpen(),
      });
    }
    // The answer can come while Desk adds the item. `finishExpiry()` moves an expired one.
    const saved = store.getRow(approvalId)?.status;
    if (!saved) return;
    if (saved !== "pending") {
      await hub.setDeskItemState("approval", approvalId, saved === "expired" ? "expired" : "resolved");
    }
    store.markOnDesk(approvalId, saved);
  }
}
