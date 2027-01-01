import type { ReactNode } from "react";

export interface UsageRingProps {
  /** One segment per usage limit (1–3). Each value is the remaining fraction, 0 to 1. */
  limits: readonly number[];
  /** Size in px. Figma: 24. */
  size?: number;
  className?: string;
}

export interface UsagePopoverProps {
  /** The same limit and Run rows as Settings > Usage. */
  codingAgents?: ReactNode;
  bots: ReactNode;
  onOpenUsage: () => void;
  className?: string;
}

export interface UsageRingButtonProps extends UsagePopoverProps {
  ringLimits: readonly number[];
  onOpen?: () => void;
}
