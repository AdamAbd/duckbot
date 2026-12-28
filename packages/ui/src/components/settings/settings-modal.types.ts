import type { ReactNode } from "react";
import type { ActionProps } from "../../lib/types";

/** One tab in the list. The list comes from the application, so a new tab changes nothing here. */
export interface SettingsModalTab {
  value: string;
  label: string;
  /** For a screen reader. The page shows only its title. */
  description?: string;
  /** A 16 px icon. */
  icon: ReactNode;
  /** Short value on the mobile list, for example `4 installed`. */
  status?: string;
  /**
   * What the User must do, for example `1 needs sign-in`. Desktop shows an amber dot and gives this
   * text to a screen reader. The mobile list shows the text in place of `status`.
   */
  attention?: string;
}

export interface SettingsModalAction extends ActionProps {
  /** Small pictures before the label, for example the logos of the connected Apps. */
  media?: ReactNode;
}

export interface SettingsModalGroup {
  label: string;
  tabs: readonly SettingsModalTab[];
}

/**
 * Global Settings Modal (880×828): the tabs at the left and the page at the right. On a phone and in
 * a narrow window, the list and the page each fill the screen.
 */
export interface SettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: readonly SettingsModalGroup[];
  tab: string;
  onTabChange: (tab: string) => void;
  /** Page title. Default: the label of the tab. */
  title?: ReactNode;
  /** Text below the title of a detail page. */
  description?: ReactNode;
  /** A new value starts the page at its top. Default: the tab. */
  pageKey?: string;
  /** Back of a detail page, on each Surface. */
  onBack?: () => void;
  /** Header action, for example `Add secret` (Vault) or `Pair a Desktop` (Computers). */
  action?: SettingsModalAction;
  /** `default` (primary) for review pages, for example `Install`. Default `outline`. */
  actionVariant?: "outline" | "default";
  children?: ReactNode;
  /** Phone and narrow window: an `ActionBar` below the page, for example a search field and a round `+`. */
  bottomBar?: ReactNode;
  /** The page fills the area and scrolls by itself, for example `Catalog`. Default: the modal scrolls. */
  fill?: boolean;
  /** Phone and narrow window: show the list, not the page. A wide window always shows both. */
  showIndex?: boolean;
  /** Phone and narrow window: Back of the first page of a tab. */
  onShowIndex?: () => void;
  /** The last row of the list on a phone and in a narrow window. */
  onLogOut?: () => void;
}

export function currentTab(groups: readonly SettingsModalGroup[], tab: string): SettingsModalTab | undefined {
  return groups.flatMap((group) => group.tabs).find((t) => t.value === tab);
}
