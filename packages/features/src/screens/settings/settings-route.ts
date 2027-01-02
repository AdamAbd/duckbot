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
  // The address of an earlier version: Notifications was a section of Account.
  if (tab === account && hash === "notifications") tab = tabs.find((t) => t.id === "notifications") ?? tab;
  const [first, ...details] = tab.pages;
  const page = details.find((p) => opens(p, search)) ?? first;
  const params: Record<string, string> = {};
  for (const name of [...Object.keys(page.when ?? {}), ...(page.reads ?? [])]) {
    const value = search.get(name);
    if (value) params[name] = value;
  }
  return { tab, page, params };
}

/** Params that open one page. The params of all other pages are cleared. */
export function settingsParams(
  tab: string,
  params: SettingsParams = {},
  current?: URLSearchParams,
): Record<string, string | null> {
  const out: Record<string, string | null> = { ...closedSettingsParams(current), settings: tab };
  if (tab === "bots") {
    // The Desk, Tasks and Routines use the same parameter for their filter.
    out["filterBot"] = current?.get(current.get("settings") === "bots" ? "filterBot" : "bot") ?? null;
    out["bot"] = null;
  }
  for (const [name, value] of Object.entries(params)) out[name] = value || null;
  return out;
}

/** Params that close the modal. */
export function closedSettingsParams(current?: URLSearchParams): Record<string, string | null> {
  const out: Record<string, string | null> = Object.fromEntries(settingsParamNames().map((name) => [name, null]));
  if (current?.get("settings") === "bots") {
    out["bot"] = current.get("filterBot");
    out["filterBot"] = null;
  } else {
    delete out["bot"];
    delete out["delete"];
    delete out["share"];
  }
  // Tasks and the Bot Panel also use `view`. Only clear `view=telegram` owned by Notifications.
  if (current?.get("view") !== "telegram") {
    delete out["view"];
  }
  return out;
}
