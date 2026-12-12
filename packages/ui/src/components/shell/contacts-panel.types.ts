import type { AppLogoName, DuckCharacter } from "../../lib/types";

export interface PinnedTileProps {
  label: string;
  /** One duck for a Bot, two for a Group. */
  characters: readonly [DuckCharacter] | readonly [DuckCharacter, DuckCharacter];
  active?: boolean;
  /** Unread count. Leave empty for none. */
  badge?: number;
  onSelect?: () => void;
}

export type SidebarRowKind = "bot" | "group" | "channel";

export interface SidebarRowProps {
  kind: SidebarRowKind;
  /** Bot, Group or Channel name (Channel without `#`). */
  name: string;
  /** Status in plain words: needs an Approval, current step, failed, or last message. Never a dot. */
  preview?: string;
  /** `failed` shows the preview in destructive. */
  status?: "default" | "failed";
  /** Unread rows show the name in medium weight. */
  unread?: boolean;
  /** Numeric unread badge (Group and Channel rows). */
  badge?: number;
  /** Bot: one duck. Group: two ducks. Channel: none (`#`). */
  characters?: readonly [DuckCharacter] | readonly [DuckCharacter, DuckCharacter];
  active?: boolean;
  onSelect?: () => void;
}

export interface ConnectAppsButtonProps {
  apps?: readonly AppLogoName[];
  onSelect?: () => void;
}

export interface ContactsSection {
  /** `Bots`, `Groups` or `Channels`. */
  label: string;
  rows: readonly (SidebarRowProps & { id: string })[];
}

export interface ContactsPanelProps {
  /** Panel title. Figma: `Chats`. */
  title?: string;
  pinned?: readonly (PinnedTileProps & { id: string })[];
  sections: readonly ContactsSection[];
  onSearch?: () => void;
  onCollapse?: () => void;
  onConnectApps?: () => void;
  /** The `+` button next to Connect apps (new Group or Channel). */
  onNew?: () => void;
  connectApps?: readonly AppLogoName[];
  className?: string;
}
