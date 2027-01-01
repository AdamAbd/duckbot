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

/** One setting that the search found. */
export interface SettingsModalResult {
  id: string;
  label: string;
  /** The name of its tab. */
  tab: string;
  /** The icon of its tab. */
  icon: ReactNode;
  /** The User opened this result, and its tab is still open. */
  active?: boolean;
}

/**
 * `Search settings`. In a wide window, the field is above the tabs and the results replace them. On a
 * phone and in a narrow window, a bar below the list opens a separate search page.
 */
export interface SettingsModalSearch {
  query: string;
  onQueryChange: (query: string) => void;
  /** The settings that match `query`. */
  results: readonly SettingsModalResult[];
  onSelect: (id: string) => void;
}

export const SETTINGS_SEARCH = {
  label: "Search settings",
  hint: "Find a setting by name, such as Theme.",
  empty: { title: "No settings found", description: "Try another word." },
} as const;

/**
 * Global Settings Modal (880×828): the tabs at the left and the page at the right. On a phone and in
 * a narrow window, the list and the page each fill the screen.
 */
export interface SettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: readonly SettingsModalGroup[];
  search?: SettingsModalSearch;
  tab: string;
  onTabChange: (tab: string) => void;
  /** Page title. Default: the label of the tab. */
  title?: ReactNode;
  /** Narrow pages can put the title below Back or supply a heading in the content. */
  narrowTitle?: "below" | "content" | undefined;
  /** Text below the title of a detail page. */
  description?: ReactNode;
  /** A new value starts the page at its top. Default: the tab. */
  pageKey?: string;
  /** Back of a detail page, on each Surface. */
  onBack?: () => void;
  /** Header action, for example `Add secret` (Vault) or `Pair a Desktop` (Computers). */
  action?: SettingsModalAction;
  /** A menu next to Back when the main action is in the bottom bar. */
  headerMenu?: ReactNode;
  /** `default` (primary) for review pages, for example `Install`. Default `outline`. */
  actionVariant?: "outline" | "default" | "icon";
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
