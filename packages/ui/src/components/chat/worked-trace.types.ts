import type { ReactNode } from "react";
import type { WorkStep, WorkedTraceData } from "./model";

export interface WorkedTraceProps extends WorkedTraceData {
  children?: ReactNode;
  /** Simple Mode: steps as sentences. Advanced Mode: thinking text and step input/output. */
  mode?: "simple" | "advanced";
  /** Override the folded-row label (default: Figma copy from `workedTraceLabel`). */
  label?: string;
  /** Controlled open state. `failed` opens by default. */
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}

export interface WorkRowProps {
  step: WorkStep;
  mode?: "simple" | "advanced";
}
