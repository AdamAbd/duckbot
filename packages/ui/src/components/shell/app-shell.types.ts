import type { ReactNode } from "react";

export interface AppShellProps {
  /** The one sidebar of web and Desktop (see `AppSidebar`). Mobile has `tabBar` and `account`. */
  sidebar: ReactNode;
  /** See `TopBar`. */
  topBar?: ReactNode;
  /** Mobile only: the raised tab bar (`MobileTabBar`) above the end of the page. Never on a page with a Composer. */
  tabBar?: ReactNode;
  /** Mobile only: the avatar (`MobileAccountButton`) at the left of a `TopBar` without Back. */
  account?: ReactNode;
  /** Page content. Chat pages put a `ChatColumn` here. */
  children: ReactNode;
  /** Composer area under the content (chat pages only). */
  composer?: ReactNode;
  /** The one 400 px right panel: Bot Panel or Thread Panel, never both. */
  rightPanel?: ReactNode;
  className?: string;
}

export interface ColumnProps {
  children: ReactNode;
  className?: string;
}

export interface PageContentProps extends ColumnProps {
  /** Mobile only: the content fills the page and scrolls by itself (`TaskBoard`). The page does not scroll. */
  fill?: boolean;
}

export interface RightPanelProps {
  /** Header title, for example `Thread`. */
  title?: string;
  /** Muted line under the title, for example `#pricing-desk`. */
  description?: string;
  /** Replaces the default title block (Bot Panel draws its own header). */
  header?: ReactNode;
  /** Name for a screen reader, when `header` replaces the title. */
  label?: string;
  onClose?: () => void;
  onBack?: () => void;
  /** Web and Desktop. Overrides the default Escape action of a panel with a Close button. Escape first goes back, then closes. */
  keyboard?: { onEscape: () => void; /** A new value: another page is in the panel. */ page: string };
  "data-testid"?: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}
