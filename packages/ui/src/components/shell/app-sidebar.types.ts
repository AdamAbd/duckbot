import type { ReactNode } from "react";
import type { AppLogoName, DuckCharacter } from "../../lib/types";

/** Main destinations in Figma order. Settings opens the Settings Modal. */
export type SidebarDestination = "chats" | "desk" | "tasks" | "routines";

export type SidebarRowKind = "bot" | "group" | "channel";

export interface SidebarRowProps {
  kind: SidebarRowKind;
  /** Bot, Group or Channel name (Channel without `#`). */
  name: string;
  /** Status in plain words: needs an Approval, current step, failed, or last message. Never a dot. */
  preview?: string;
  /** Color of the preview. The words carry the status. `approval`: orange. `failed`: destructive. */
  status?: "default" | "approval" | "failed";
  /** Time of the last message, for example `09:41`, `Mon`, or `8 Dec`. */
  time?: string;
  /** Number of unread messages. Zero shows no badge. */
  unread?: number;
  /** Bot: one duck. Group: two ducks. Channel: none (`#`). */
  characters?: readonly [DuckCharacter] | readonly [DuckCharacter, DuckCharacter];
  active?: boolean;
  onIntent?: () => void;
  onSelect?: () => void;
}

export type SidebarItem = SidebarRowProps & { id: string };

export interface SidebarLoad {
  label: string;
  /** Without a retry action, the first read is still in progress. */
  retry?: () => void;
}

export interface ConnectAppsButtonProps {
  apps?: readonly AppLogoName[];
  onSelect?: () => void;
}

/**
 * Mobile draws only the part with the conversations, on the page Chats. The other parts are in `MobileTabBar`,
 * `MobileCreateMenu`, and `MobileAccountButton`.
 */
export interface AppSidebarProps {
  /** Desktop window: the header is the title bar. `macos` keeps space for the window buttons. */
  desktop?: "macos" | "standard";
  /**
   * The remembered choice of the User. Default: open. A narrow web window does not use it: there the
   * sidebar starts hidden and opens over the page. Mobile ignores it.
   */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  active?: SidebarDestination;
  onIntent?: (destination: SidebarDestination) => void;
  onNavigate?: (destination: SidebarDestination) => void;
  /** Number of Desk items that need the User. Zero shows no badge. */
  deskCount?: number;
  pinned?: readonly SidebarItem[];
  pending?: readonly SidebarLoad[];
  /** All other Bots, Groups and Channels. */
  recent?: readonly SidebarItem[];
  /** Mobile only: the field `Search chats` shows above the lists. */
  searching?: boolean;
  onCloseSearch?: () => void;
  /** The User selected `New Bot`, `New Group` or `New Channel` in the menu of `+`. */
  onNew?: (kind: SidebarRowKind) => void;
  onConnectApps?: () => void;
  /** User Menu slot (see `UserMenu`). */
  user?: ReactNode;
  /** Usage Ring slot (see `UsageRingButton`). */
  usage?: ReactNode;
  onOpenSettings?: () => void;
  className?: string;
}

/** The menu of the `+` button. */
export const NEW_ITEMS: ReadonlyArray<{ kind: SidebarRowKind; label: string }> = [
  { kind: "bot", label: "New Bot" },
  { kind: "group", label: "New Group" },
  { kind: "channel", label: "New Channel" },
];

/** For a screen reader. */
export function unreadLabel(count: number): string {
  return count > 99 ? "More than 99 unread messages" : `${count} unread ${count === 1 ? "message" : "messages"}`;
}
