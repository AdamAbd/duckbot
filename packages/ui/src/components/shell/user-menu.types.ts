export interface UserMenuProps {
  name: string;
  email: string;
  /** Initials in the avatar, for example `AA`. */
  initials: string;
  /** The address of the account picture. It shows in place of the initials. */
  picture?: string | undefined;
  onAdmin?: (() => void) | undefined;
  onAccount?: () => void;
  onNotifications?: () => void;
  onLogOut?: () => void;
  /** Controlled open state (optional). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}
