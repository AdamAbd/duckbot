import type { ReactNode } from "react";

export interface AppShellProps {
  /** Rail + Contacts Panel (see `AppSidebar`). */
  sidebar: ReactNode;
  /** Quiet-pill Top Bar. */
  topBar?: ReactNode;
  /** Page content. Chat pages put a `ChatColumn` here. */
  children: ReactNode;
  /** Composer area under the content (chat pages only). */
  composer?: ReactNode;
  /** The one 400 px right panel: Bot Panel or Thread Panel, never both. */
  rightPanel?: ReactNode;
  /** Web and Desktop: dims the main area under an open overlay panel. Mobile panels cover the screen. */
  dimMain?: boolean;
  className?: string;
}

export interface AppSidebarProps {
  desktop?: "macos" | "standard";
  onToggle?: () => void;
  rail: ReactNode;
  /** Contacts Panel. Leave empty to show the rail only (panel collapsed). */
  panel?: ReactNode;
  className?: string;
}

export interface ColumnProps {
  children: ReactNode;
  className?: string;
}

export interface RightPanelProps {
  /** Header title, for example `Thread`. */
  title?: string;
  /** Muted line under the title, for example `#pricing-desk`. */
  description?: string;
  /** Replaces the default title block (Bot Panel draws its own header). */
  header?: ReactNode;
  onClose?: () => void;
  onBack?: () => void;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}
