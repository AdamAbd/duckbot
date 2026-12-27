import type { ReactNode } from "react";

/** Details of one item over its page: a dialog on wide screens, a bottom drawer on phones. */
export interface DetailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: ReactNode;
  /** Main action: right in the dialog, first in the drawer. */
  primaryAction?: ReactNode;
  secondaryAction?: ReactNode;
}
