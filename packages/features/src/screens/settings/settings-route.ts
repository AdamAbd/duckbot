import type { SettingsPage, SettingsParams, SettingsTab } from "./settings-tab";
import { SETTINGS_TABS } from "./tabs";

/**
 * Settings Modal address (routes.md "Global Settings Modal"). Every page is a set of query params
 * on the current route, so a link opens the exact page and Back closes detail pages. The tab list
 * declares the params.
 */

export interface SettingsView {
  tab: SettingsTab;
  page: SettingsPage;
  params: SettingsParams;
  section?: string;
}

/**
 * Every query param that the Settings Modal owns (removed on close). An address has them in this order:
 * first the params that open a page, then the params that a page reads.
 */
export function settingsParamNames(): string[] {
  const pages = SETTINGS_TABS.flatMap((tab) => tab.pages);
  const opened = pages.flatMap((page) => Object.keys(page.when ?? {}));
  return ["settings", ...new Set([...opened, ...pages.flatMap((page) => page.reads ?? [])])];
}

export function isSettingsOpen(search: URLSearchParams): boolean {
  return search.has("settings");
}

/** The tabs of this Surface. */
export function settingsTabs(mobile: boolean): SettingsTab[] {
  return SETTINGS_TABS.filter((tab) => mobile || !tab.mobileOnly);
}

function opens(page: SettingsPage, search: URLSearchParams): boolean {
  return Object.entries(page.when ?? {}).every(([name, value]) =>
    value === true ? Boolean(search.get(name)) : search.get(name) === value,
  );
}

/** Resolve the open page from query params and hash. Unknown values fall back to Account. */
export function resolveSettings(search: URLSearchParams, hash: string, tabs: readonly SettingsTab[]): SettingsView {
  const account = tabs[0]!;
  const raw = search.get("settings");
  let tab = tabs.find((t) => t.id === raw) ?? account;
  let section: string | undefined;
  // Both links open Notifications. Without this tab, they open its section in Account.
  if (raw === "notifications" || (tab === account && hash === "notifications")) {
    const notifications = tabs.find((t) => t.id === "notifications");
    if (notifications) tab = notifications;
    else section = "notifications";
  }
  const [first, ...details] = tab.pages;
  const page = details.find((p) => opens(p, search)) ?? first;
  const params: Record<string, string> = {};
  for (const name of [...Object.keys(page.when ?? {}), ...(page.reads ?? [])]) {
    const value = search.get(name);
    if (value) params[name] = value;
  }
  return { tab, page, params, ...(section ? { section } : {}) };
}

/** Params that open one page. The params of all other pages are cleared. */
export function settingsParams(tab: string, params: SettingsParams = {}): Record<string, string | null> {
  const out: Record<string, string | null> = { ...closedSettingsParams(), settings: tab };
  for (const [name, value] of Object.entries(params)) out[name] = value || null;
  return out;
}

/** Params that close the modal. */
export function closedSettingsParams(): Record<string, null> {
  return Object.fromEntries(settingsParamNames().map((name) => [name, null]));
}
