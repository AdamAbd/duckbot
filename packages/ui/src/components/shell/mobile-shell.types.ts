import type { SidebarDestination, SidebarRowKind } from "./app-sidebar.types";

/** The raised tab bar of the mobile app (Figma `Feature / Shell / Mobile Tab Bar`). The web part draws nothing. */
export interface MobileTabBarProps {
  /** Only this tab shows its name. */
  active?: SidebarDestination;
  onIntent?: (destination: SidebarDestination) => void;
  onNavigate?: (destination: SidebarDestination) => void;
  /** Number of Desk items that need the User. Zero shows no badge. */
  deskCount?: number;
  /** The round button beside the tabs. */
  onSearch?: () => void;
}

/** The `+` button of Chats with its menu (Figma `Feature / Shell / Mobile Create Menu`). The web part draws nothing. */
export interface MobileCreateMenuProps {
  onNew?: (kind: SidebarRowKind) => void;
  onConnectApps?: () => void;
}

/** The avatar at the left of the mobile Top Bar. It opens Settings. The web part draws nothing. */
export interface MobileAccountButtonProps {
  /** For example `AA`. */
  initials: string;
  /** The address of the account picture. It shows in place of the initials. */
  picture?: string | undefined;
  onSelect?: () => void;
}
