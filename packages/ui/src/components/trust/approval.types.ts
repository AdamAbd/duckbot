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
  /** For example `Chief of Staff wants to send this from your Gmail.` Expired uses the fixed expired copy. */
  description: string;
  /** What exactly will happen (the exact call inputs, redacted of Secrets). */
  details?: readonly ApprovalDetail[];
  status: ApprovalStatus;
  /** Why the expired card has no buttons. Default: `No answer in 24 hours, so nothing was sent.` */
  expiredDescription?: string;
  onApprove?: () => void;
  onDeny?: () => void;
  className?: string;
}

export interface ApprovalDetailsProps {
  details: readonly ApprovalDetail[];
}

export interface ApprovalResultProps {
  result: "approved" | "denied";
  /** Default: `You approved · <summary>` / `You denied · Nothing was sent`. */
  label?: string;
  className?: string;
}

export interface DockedApprovalProps {
  /** For example `Waiting for you · 1 of 2`. */
  meta: string;
  title: string;
  description: string;
  status?: ApprovalStatus;
  /** Click on the title scrolls to the inline card. */
  onShow?: () => void;
  /** Without it, the button is `Show`: the User must read the inline card before an answer. */
  onApprove?: () => void;
  onDeny?: () => void;
  className?: string;
}
