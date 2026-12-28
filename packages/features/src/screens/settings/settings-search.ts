import type { PlatformKind } from "@duckbot/data";
import type { SearchableSetting, SettingsTab } from "./settings-tab";

export interface FoundSetting {
  id: string;
  tab: SettingsTab;
  setting: SearchableSetting;
}

/**
 * `Search settings`: finds a setting by its name or its other words, in the order of the tabs. If no
 * setting matches, the name of a tab finds its settings, for example `Vault`. It reads only the tab
 * list, so a new tab changes nothing here. It is separate from `q`, the search in one page.
 */
export function searchSettings(tabs: readonly SettingsTab[], query: string, surface: PlatformKind): FoundSetting[] {
  const text = query.trim().toLowerCase();
  if (!text) return [];
  const all = tabs.flatMap((tab) =>
    tab.settings
      .filter((s) => (surface === "desktop" || !s.desktopOnly) && (surface !== "mobile" || !s.notOnMobile))
      .map((setting) => ({ id: `${tab.id}/${setting.label}`, tab, setting })),
  );
  const parts = text.split(/\s+/);
  const found = all.filter(({ setting }) => {
    const names = [setting.label, ...(setting.words ?? [])].join("\n").toLowerCase();
    return parts.every((part) => names.includes(part));
  });
  return found.length > 0 ? found : all.filter(({ tab }) => tab.label.toLowerCase().startsWith(text));
}
