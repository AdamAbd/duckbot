import type { ReactNode } from "react";
import type { ActionProps } from "../../lib/types";

export interface ErrorCardProps {
  title: string;
  description: string;
  /** The one button: `Try again` (Outline). */
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export interface ModelErrorProps {
  /** Default `Your model key was rejected`. */
  title?: string;
  /** Default `Update it in Settings. Your message is saved.` */
  description?: string;
  onRetry?: () => void;
  onUpdateKey?: () => void;
  className?: string;
}

export interface PlanCardProps {
  disabled?: boolean;
  title: string;
  description?: string;
  steps: readonly string[];
  /** Ask for a change to the plan. */
  onChange?: () => void;
  onGo?: () => void;
  className?: string;
}

export interface RoundLimitProps {
  onContinue?: () => void;
  onSummary?: () => void;
  /** The action that waits for the server. */
  pending?: "continue" | "summary";
  className?: string;
}

export interface Choice {
  id: string;
  label: string;
  description?: string;
}

export interface ChoiceListCardProps {
  /** Line above the title, for example `DeskCardHeader`. */
  meta?: ReactNode;
  title: string;
  description?: string;
  choices: readonly Choice[];
  value?: string;
  onValueChange?: (id: string) => void;
  /** Below the choices, for example more values or an error. */
  children?: ReactNode;
  /** The server works on the answer: this text replaces the actions, and the choices do not change. */
  busyLabel?: string;
  /** Primary action, for example `Pick slot`. Optional secondary. */
  primaryAction: ActionProps;
  secondaryAction?: ActionProps;
  className?: string;
}

export interface FormField {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  /** Invalid state: the label and border turn destructive and this text shows below. */
  error?: string;
}

export interface FormCardProps {
  title: string;
  description?: string;
  fields: readonly FormField[];
  onFieldChange?: (id: string, value: string) => void;
  primaryAction: ActionProps;
  secondaryAction?: ActionProps;
  className?: string;
}

export interface DockedQuestionProps {
  /** For example `Question · 1 of 2`. */
  meta: string;
  question: string;
  choices: readonly Choice[];
  /** Several answers allowed: checkboxes instead of radios. */
  multiple?: boolean;
  value?: readonly string[];
  onValueChange?: (ids: string[]) => void;
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  className?: string;
}
