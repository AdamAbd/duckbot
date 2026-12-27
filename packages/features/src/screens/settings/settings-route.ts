import type { SettingsTab } from "@duckbot/ui";

/**
 * Settings Modal address (routes.md "Global Settings Modal"). Every view is a set of query params
 * on the current route, so a link opens the exact page and Back closes drill-ins.
 */
export type SettingsView =
  | { page: "account"; section?: "notifications" }
  | { page: "models" }
  | { page: "provider"; provider: string }
  | { page: "add-provider" }
  | { page: "apps"; q: string }
  | { page: "add-mcp" }
  | { page: "mcp"; id: string }
  | { page: "skills" }
  | { page: "add-skill" }
  | { page: "skill-review"; skill: string }
  | { page: "vault" }
  | { page: "computers"; pair: boolean; add?: "cloud" }
  | { page: "usage" };

/** Every query param the Settings Modal owns (removed on close). */
export const SETTINGS_PARAMS = ["settings", "provider", "add", "q", "mcp", "review", "pair"] as const;

const TABS: readonly SettingsTab[] = ["account", "models", "apps", "skills", "vault", "computers", "usage"];

export function isSettingsOpen(search: URLSearchParams): boolean {
  return search.has("settings");
}

/** Resolve the open page from query params and hash. Unknown values fall back to Account. */
export function resolveSettingsView(search: URLSearchParams, hash = ""): { tab: SettingsTab; view: SettingsView } {
  const raw = search.get("settings") ?? "";
  // `?settings=notifications` is the mobile list entry; desktop shows Account at that section.
  if (raw === "notifications") return { tab: "account", view: { page: "account", section: "notifications" } };
  const tab: SettingsTab = (TABS as readonly string[]).includes(raw) ? (raw as SettingsTab) : "account";
  const add = search.get("add");
  switch (tab) {
    case "account":
      return {
        tab,
        view: hash === "notifications" ? { page: "account", section: "notifications" } : { page: "account" },
      };
    case "models": {
      if (add === "provider") return { tab, view: { page: "add-provider" } };
      const provider = search.get("provider");
      return { tab, view: provider ? { page: "provider", provider } : { page: "models" } };
    }
    case "apps": {
      if (add === "mcp") return { tab, view: { page: "add-mcp" } };
      const mcp = search.get("mcp");
      if (mcp) return { tab, view: { page: "mcp", id: mcp } };
      return { tab, view: { page: "apps", q: search.get("q") ?? "" } };
    }
    case "skills": {
      const review = search.get("review");
      if (add === "skill" && review) return { tab, view: { page: "skill-review", skill: review } };
      if (add === "skill") return { tab, view: { page: "add-skill" } };
      return { tab, view: { page: "skills" } };
    }
    case "vault":
      return { tab, view: { page: "vault" } };
    case "computers":
      if (search.get("pair") === "desktop") return { tab, view: { page: "computers", pair: true } };
      return { tab, view: { page: "computers", pair: false, ...(add === "cloud" ? { add } : {}) } };
    case "usage":
      return { tab, view: { page: "usage" } };
  }
}

/** Params that open one view (drill-in params of other views are cleared). */
export function settingsParams(view: SettingsView): Record<string, string | null> {
  const cleared: Record<string, string | null> = Object.fromEntries(SETTINGS_PARAMS.map((k) => [k, null]));
  switch (view.page) {
    case "account":
      return { ...cleared, settings: "account" };
    case "models":
      return { ...cleared, settings: "models" };
    case "provider":
      return { ...cleared, settings: "models", provider: view.provider };
    case "add-provider":
      return { ...cleared, settings: "models", add: "provider" };
    case "apps":
      return { ...cleared, settings: "apps", q: view.q || null };
    case "add-mcp":
      return { ...cleared, settings: "apps", add: "mcp" };
    case "mcp":
      return { ...cleared, settings: "apps", mcp: view.id };
    case "skills":
      return { ...cleared, settings: "skills" };
    case "add-skill":
      return { ...cleared, settings: "skills", add: "skill" };
    case "skill-review":
      return { ...cleared, settings: "skills", add: "skill", review: view.skill };
    case "vault":
      return { ...cleared, settings: "vault" };
    case "computers":
      return { ...cleared, settings: "computers", pair: view.pair ? "desktop" : null, add: view.add ?? null };
    case "usage":
      return { ...cleared, settings: "usage" };
  }
}

/** Params that close the modal. */
export function closedSettingsParams(): Record<string, null> {
  return Object.fromEntries(SETTINGS_PARAMS.map((k) => [k, null]));
}
