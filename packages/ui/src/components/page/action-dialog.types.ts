import type { ReactNode } from "react";

export interface DialogAction {
  label: string;
  onAction: () => void;
  disabled?: boolean | undefined;
  /** The User waits for a server. See `loading` of `Button`. */
  loading?: boolean | undefined;
  /** Allow Cancel during a check that makes no changes. */
  cancelWhileLoading?: boolean;
  /** For example `Saving…`. */
  loadingLabel?: string | undefined;
}

/**
 * One question or one short form (Figma `Dialog / Action`): a title, a body and at most two buttons. It is a dialog
 * on web and Desktop, and a drawer from the bottom on a phone.
 *
 * By default, a loading action cannot stop. `Cancel`, ×, Escape and Back wait for the answer.
 */
export interface ActionDialogProps {
  open: boolean;
  /** Called with `false` for `Cancel`, ×, Escape, Back and a press outside. */
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Navigation controls for a drawer with more than one page. */
  onBack?: (() => void) | undefined;
  onClose?: (() => void) | undefined;
  /** More space for a summary with several rows. */
  wide?: boolean;
  /** A logo before the title. */
  media?: ReactNode;
  /** Mobile drawer artwork and optional action below Save. */
  illustration?: ReactNode;
  footerLink?: ReactNode;
  description?: string | undefined;
  children?: ReactNode;
  /** An error that belongs to no field. It shows above the buttons. */
  error?: string | null | undefined;
  /** At the right in the dialog, first in the drawer. */
  primaryAction?: DialogAction | undefined;
  /** Use null for a single button. The default is Cancel with a main action. Your own action does not lock: set `disabled` if it must wait. */
  secondaryAction?: DialogAction | null | undefined;
  /** The main action deletes, removes or disconnects something: its button is red. Not for an action to turn off. */
  danger?: boolean;
}
