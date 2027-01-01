export interface UsageRingProps {
  /** One segment per usage limit (1–3). Each value is the remaining fraction, 0 to 1. */
  limits: readonly number[];
  /** Size in px. Figma: 24. */
  size?: number;
  className?: string;
}

export interface UsageRingButtonProps {
  ringLimits: readonly number[];
  /** Opens Settings > Usage. */
  onClick: () => void;
}
