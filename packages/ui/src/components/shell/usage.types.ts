export interface UsageRingProps {
  /** One segment per usage limit (1–3). Each value is the used fraction, 0 to 1. */
  limits: readonly number[];
  /** Size in px. Figma: 24. */
  size?: number;
  className?: string;
}

export interface UsageLimit {
  /** For example `5-hour limit`. */
  label: string;
  /** Used fraction, 0 to 1. Shown as a percent. Never money. */
  used: number;
  /** For example `Resets at 2:30 PM`. */
  resets: string;
}

export interface UsagePopoverProps {
  /** Duck Bot data lines, for example `450 requests · Updated 10:12`. */
  botLines: readonly string[];
  /** Coding Agent vendor limits on one Desktop. Leave empty when no Desktop reports usage. */
  codingAgents?: {
    desktopName: string;
    agentName: string;
    limits: readonly UsageLimit[];
    /** For example `Checked 10:12`. Always shown (ADR 0009). */
    checked: string;
  };
  className?: string;
}

export interface UsageRingButtonProps extends UsagePopoverProps {
  ringLimits: readonly number[];
}
