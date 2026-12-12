export interface UserMenuProps {
  name: string;
  email: string;
  /** Initials in the rail avatar, for example `AA`. */
  initials: string;
  onAccount?: () => void;
  onNotifications?: () => void;
  onLogOut?: () => void;
  /** Controlled open state (optional). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}
