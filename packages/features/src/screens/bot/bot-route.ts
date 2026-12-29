import type { BotPanelView } from "@duckbot/ui";

/**
 * Bot Panel address (routes.md "Bot Panel"): `/chat/<bot>?panel=<tab>` plus `&view=`, `&botApp=`, `&mode=`,
 * `&export=memory` and `&delete=1`. The Memory views belong to the Memory screens; this host only links them.
 */
export type ProfileView = "models" | "apps" | "skills" | "computers";
export type MemoryDrill = "profile" | "long-term" | "changes" | "activity" | "export";

export type BotPanelState =
  /** `app`: the page of one App, above `apps`. Its name in the address is `botApp`, because Settings owns `app`. */
  | { tab: "profile"; drill: ProfileView | null; app?: string }
  | { tab: "policy"; drill: "runs" | null; custom: boolean }
  | { tab: "memory"; drill: MemoryDrill | null };

/** Every query param the Bot Panel owns (removed on close). */
export const BOT_PANEL_PARAMS = ["panel", "view", "botApp", "mode", "export", "delete"] as const;

/** The names in the address. `brain` and `computer` are earlier names, which old links still have. */
const PROFILE_VIEWS = new Map<string | null, ProfileView>([
  ["models", "models"],
  ["brain", "models"],
  ["apps", "apps"],
  ["skills", "skills"],
  ["computers", "computers"],
  ["computer", "computers"],
]);
const MEMORY_DRILLS = ["profile", "long-term", "changes", "activity"] as const;

export function isBotPanelOpen(search: URLSearchParams): boolean {
  return ["profile", "policy", "memory"].includes(search.get("panel") ?? "");
}

export function resolveBotPanel(search: URLSearchParams): BotPanelState | null {
  const panel = search.get("panel");
  const view = search.get("view");
  if (panel === "profile") {
    const drill = PROFILE_VIEWS.get(view) ?? null;
    const app = drill === "apps" && search.get("botApp");
    return { tab: "profile", drill, ...(app ? { app } : {}) };
  }
  if (panel === "policy") {
    return {
      tab: "policy",
      drill: view === "runs" ? "runs" : null,
      // `advanced` is the earlier name, which old links still have.
      custom: ["custom", "advanced"].includes(search.get("mode") ?? ""),
    };
  }
  if (panel === "memory") {
    if (search.get("export") === "memory") return { tab: "memory", drill: "export" };
    return { tab: "memory", drill: (MEMORY_DRILLS as readonly string[]).includes(view ?? "") ? (view as never) : null };
  }
  return null;
}

export function botPanelParams(
  tab: BotPanelView,
  extra: { view?: string; botApp?: string; mode?: string; export?: string; delete?: string } = {},
) {
  return {
    panel: tab,
    view: extra.view ?? null,
    botApp: extra.botApp ?? null,
    mode: extra.mode ?? null,
    export: extra.export ?? null,
    delete: extra.delete ?? null,
  };
}

export function closedBotPanelParams(): Record<string, null> {
  return Object.fromEntries(BOT_PANEL_PARAMS.map((k) => [k, null]));
}

/** `/chat/<bot>` -> `<bot>`. */
export function botFromPath(pathname: string): string | null {
  const m = /^\/chat\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(pathname);
  return m?.[1] ?? null;
}
