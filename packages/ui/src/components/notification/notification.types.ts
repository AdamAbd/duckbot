import type { ActionProps, DuckCharacter } from "../../lib/types";

/** Where the notification shows (Figma `Surface`). */
export type NotificationSurface = "mobile-push" | "web-push" | "desktop-native" | "desktop-native-phase-2";

/** What it is about (Figma `Kind`). Never shows Secret values or money. */
export type NotificationKind = "approval-needed" | "secret-needed" | "missed-run" | "run-started";

/**
 * A preview of one OS / browser notification, for galleries, onboarding and tests.
 * Real pushes are drawn by the OS; this matches what they show. Max 2 actions (Outline then primary).
 */
export interface NotificationPreviewProps {
  surface: NotificationSurface;
  kind: NotificationKind;
  bot: string;
  character: DuckCharacter;
  body: string;
  time?: string;
  /** Overrides the default actions for the kind. `Desktop native` (Phase 1) never shows actions. */
  actions?: ActionProps[];
  className?: string;
}

/** Chrome's own Web Push permission prompt (browser chrome, shown for reference): Block then Allow. */
export interface BrowserPermissionPromptProps {
  origin?: string;
  onBlock?: () => void;
  onAllow?: () => void;
  className?: string;
}
