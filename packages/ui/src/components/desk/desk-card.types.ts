import type { ActionProps, DuckCharacter, Viewport } from "../../lib/types";

/**
 * Desk feed card kinds (Figma `Feature / Desk / Desk Card`):
 * - `needs-you`: Skip (Outline) + Run now.
 * - `done`: Got it (Outline) + Open chat.
 * - `expired`: an Approval with no answer in 24 hours; neutral `Expired` badge.
 * - `proposal`: a Profile Proposal from Dreaming (field + change), Deny + Approve.
 * - `usage`: a usage warning as a share of a limit, never money. Got it + Change limit.
 */
export type DeskCardKind = "needs-you" | "done" | "expired" | "proposal" | "usage";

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
  /** Outline action. Defaults follow the kind (Skip, Got it, Deny). */
  secondaryAction?: ActionProps;
  /** Primary action. Defaults follow the kind (Run now, Open chat, Approve, Change limit). */
  primaryAction?: ActionProps;
  viewport?: Viewport;
  className?: string;
}
