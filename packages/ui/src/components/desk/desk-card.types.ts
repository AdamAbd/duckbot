import type { ActionProps, DuckCharacter, Viewport } from "../../lib/types";
import type { ApprovalDetail } from "../trust/approval.types";

/**
 * Desk feed card kinds (Figma `Feature / Desk / Desk Card`):
 * - `needs-you`: Run now + Skip.
 * - `done`: Open chat + Got it, both quiet: the card does not wait for the User.
 * - `expired`: an Approval with no answer in 24 hours; neutral `Expired` badge.
 * - `proposal`: a Profile Proposal from Dreaming (field + change), Approve + Deny.
 * - `usage`: a usage warning as a share of a limit, never money. Change limit + Got it.
 */
export type DeskCardKind = "needs-you" | "done" | "expired" | "proposal" | "usage";

/** First line of each card on Desk: who asks, and the source at the right. Other cards take it as `meta`. */
export interface DeskCardHeaderProps {
  bot: string;
  character: DuckCharacter;
  /** Routine or app · time, for example `Morning brief · 08:02`. */
  source: string;
  expired?: boolean;
}

export interface DeskCardProps {
  kind: DeskCardKind;
  bot: string;
  character: DuckCharacter;
  /** Routine or app · time, for example `Morning brief · 08:02`. */
  source: string;
  title: string;
  body?: string;
  /** Proposal only: the profile field, for example `Work hours`. */
  field?: string;
  /** Proposal only: the old and the new value. */
  change?: { from: string; to: string };
  /** Approval only: every value of the request. */
  details?: readonly ApprovalDetail[];
  /** Approval only: it waits for the User, so the card shows `Needs your Approval`. */
  needsApproval?: boolean;
  /** The last answer failed. The card stays, and the User can answer again. */
  error?: string;
  /** Second button. Defaults follow the kind (Skip, Got it, Deny). */
  secondaryAction?: ActionProps;
  /** Main action, first. Defaults follow the kind (Run now, Open chat, Approve, Change limit). */
  primaryAction?: ActionProps;
  viewport?: Viewport;
  className?: string;
}
