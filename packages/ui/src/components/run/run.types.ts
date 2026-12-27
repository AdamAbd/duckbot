import type { ActionProps, AppLogoName } from "../../lib/types";
import type { WorkStep, WorkedTraceState } from "../chat/model";

export type DiffLineKind = "context" | "added" | "removed";

export interface DiffLine {
  kind: DiffLineKind;
  text: string;
}

/**
 * Coding Agent Run inside chat: one Worked Trace row (agent logo + `Claude Code · <step> · <time>`),
 * then the computer and folder, the diff, and `Open Run`. Stop lives in the Composer.
 */
export interface CodingAgentRunProps {
  agent: { name: string; logo: AppLogoName };
  mode?: "simple" | "advanced";
  /** The row with the steps. `hidden`: no row, only the result. `open`: the row starts open. */
  traceDisplay?: "auto" | "hidden" | "open";
  state: WorkedTraceState;
  steps: readonly WorkStep[];
  elapsedMs: number;
  /** Computer and folder, for example `MacBook Pro · ~/Code/duckbot`. Always visible. */
  place?: string;
  /** File path of the diff, for example `src/auth/session.ts`. */
  file?: string;
  diff?: DiffLine[];
  /**
   * Newest output lines of the Run (live while it works, kept after it ends). Shown when there is
   * no diff. The caller keeps it short (at most 6 lines).
   */
  output?: readonly string[];
  onOpenRun?: () => void;
  className?: string;
}

export interface SurfaceMetric {
  label: string;
  /** Big value, 24 px (metric exception). */
  value: string;
}

/** Structured result surface: metrics, a short list, next-step buttons (Outline then Default). */
export interface SurfaceOutputProps {
  metrics: SurfaceMetric[];
  items?: { id: string; label: string; badge?: string }[];
  secondaryAction?: ActionProps;
  primaryAction?: ActionProps;
  className?: string;
}
