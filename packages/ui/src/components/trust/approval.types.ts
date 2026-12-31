import type { ReactNode } from "react";

/**
 * Approval UI state always comes from the server `ApprovalStore` (ADR 0011). A click only calls
 * `onApprove`/`onDeny`; the parent passes the next `status` when the server answers.
 */
export type ApprovalStatus = "pending" | "approving" | "denying" | "expired";

export interface ApprovalDetail {
  /** For example `To` → `product-team@company.com`. */
  label: string;
  value: string;
  /** Monospaced text that keeps its lines, for example a command. All of it is on the card. */
  code?: boolean;
}

export interface ApprovalCardProps {
  /** For example `Send an email to the product team`. */
  title: string;
  icon?: ReactNode;
  /** For example `Chief of Staff wants to send this from your Gmail.` Expired uses the fixed expired copy. */
  description: string;
  /** What exactly will happen (the exact call inputs, redacted of Secrets). */
  details?: readonly ApprovalDetail[];
  status: ApprovalStatus;
  /** Why the expired card has no buttons. Default: `No answer in 24 hours, so the action did not run.` */
  expiredDescription?: string;
  /** The last answer failed. The card stays, and the User can answer again. */
  error?: string;
  onApprove?: () => void;
  onDeny?: () => void;
  className?: string;
}

export interface ApprovalPendingProps {
  className?: string;
  /** After the label, for example `1 of 2`. */
  detail?: string;
}

export interface ApprovalDetailsProps {
  details: readonly ApprovalDetail[];
}

export interface ApprovalResultProps {
  result: "approved" | "denied";
  /** Default: `You approved · <summary>` / `You denied`. */
  label?: string;
  className?: string;
}

export interface DockedApprovalProps {
  /** Shows after `Needs your Approval`, for example `1 of 2`. */
  meta: string;
  title: string;
  description: string;
  status?: ApprovalStatus;
  /** The last answer failed. */
  error?: string;
  /** Click on the title or on `Show all values` scrolls to the inline card. */
  onShow?: () => void;
  /** Without it, the button is `Show`: the User must read the inline card before an answer. */
  onApprove?: () => void;
  onDeny?: () => void;
  className?: string;
}
