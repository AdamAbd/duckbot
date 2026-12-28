import { notifyManager, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { LucideIcon } from "lucide-react";
import { useCallback, useSyncExternalStore, type ComponentType } from "react";

/**
 * One Settings tab. `tabs.tsx` has the list, and the shell (`settings-host.tsx`, `settings-route.ts`
 * and `SettingsModal`) reads everything from it. See docs/architecture/routes.md#add-a-settings-tab.
 */

/** Parameters of one page in the address, without `settings`. An empty value counts as absent. */
export type SettingsParams = Readonly<Record<string, string>>;

export interface OpenSettingsOptions {
  /** Default: the current tab. */
  tab?: string;
  /** Replace the history entry, for example after a save. */
  replace?: boolean;
}

export interface SettingsPageProps {
  /** Only the parameters that this page declares in `when` and `reads`. */
  params: SettingsParams;
  /** Part of the page to bring into view (`#notifications`). */
  section?: string;
  /** Open a page by its parameters. `open({})` opens the first page of the tab. */
  open: (params: SettingsParams, options?: OpenSettingsOptions) => void;
  onSignedOut: () => void;
}

/** A fixed text, or a component when the text needs data, for example the name of a provider. */
export type SettingsText = string | ComponentType<{ params: SettingsParams }>;

export interface SettingsPage {
  /** This page opens when the address has all these parameters. `true` is any value. */
  when?: Readonly<Record<string, string | true>>;
  /** More parameters that this page uses, for example `q`. */
  reads?: readonly string[];
  /** Default: the label of the tab. */
  title?: SettingsText;
  description?: SettingsText;
  /** The page fills the modal and scrolls by itself. A page with `Catalog` needs it. */
  fill?: true;
  /** Where Back goes. Default: the first page of the tab. */
  back?: SettingsParams | ((params: SettingsParams) => SettingsParams);
  /** The page sets its header action with `useHeaderAction`. */
  Page: ComponentType<SettingsPageProps>;
  /** Phone and narrow window: the controls of the bar below the page. Keep its state in the parameters. */
  BottomBar?: ComponentType<Pick<SettingsPageProps, "params" | "open">>;
}

export interface SettingsStatus {
  /** Short value on the mobile list, for example `4 installed`. */
  value?: string;
  /** What the User must do, for example `1 needs sign-in`: the amber dot and its text. */
  attention?: string;
}

/** One setting that `Search settings` finds (#69). */
export interface SearchableSetting {
  label: string;
  /** Other words for it. */
  words?: readonly string[];
  /** The page that has it. Default: the first page of the tab. */
  params?: SettingsParams;
  /** The setting shows only in the Desktop app. */
  desktopOnly?: true;
  /** The mobile app does not have the setting. */
  notOnMobile?: true;
}

export const SETTINGS_GROUPS = ["You", "Bots"] as const;

export interface SettingsTab {
  /** The value of `?settings=`. */
  id: string;
  group: (typeof SETTINGS_GROUPS)[number];
  label: string;
  /** For a screen reader. */
  description: string;
  icon: LucideIcon;
  /** The tab shows only in the mobile app. */
  mobileOnly?: true;
  /** The first page of the tab, then the detail pages. The first detail page that matches opens. */
  pages: readonly [SettingsPage, ...SettingsPage[]];
  /** A hook. Use data that the app has already (`useCached`), or one read when the dot needs it. Never add a poll here. */
  useStatus?: () => SettingsStatus;
  settings: readonly SearchableSetting[];
}

/** Data that another part of the app loaded. It never sends a request. */
export function useCached<T>(key: QueryKey): T | undefined {
  const qc = useQueryClient();
  const read = () => qc.getQueryData<T>(key);
  return useSyncExternalStore(
    useCallback((onChange) => qc.getQueryCache().subscribe(notifyManager.batchCalls(onChange)), [qc]),
    read,
    read,
  );
}
