import type { Bot } from "@duckbot/domain";
import type { BotPanelView } from "@duckbot/ui";
import type { ComponentType } from "react";
import { BotComputer } from "../computer/bot-computer";
import type { SettingsParams } from "../settings/settings-tab";
import type { botPanelParams, ProfileView } from "./bot-route";
import { BotAppView } from "./pages/app";
import { BotAppsView } from "./pages/apps";
import { BotModelsView } from "./pages/models";
import { PolicyTab } from "./pages/policy";
import { ProfileTab } from "./pages/profile";
import { RunsView } from "./pages/runs";
import { BotSkillsView } from "./pages/skills";

export interface BotPageProps {
  bot: Bot;
  /** The tab `Custom` of Policy, from `&mode=`. */
  custom: boolean;
  /** One App in `Apps`, from `&botApp=`. */
  app: string | undefined;
  /** Open a tab of this panel, or one of its pages with `{ view }`. */
  open: (tab: BotPanelView, extra?: Parameters<typeof botPanelParams>[1]) => void;
  /** Open Settings above the panel. */
  openSettings: (tab: "models" | "apps" | "skills" | "computers", params?: SettingsParams) => void;
  navigate: (href: string) => void;
}

export interface BotPage {
  title: string;
  Page: ComponentType<BotPageProps>;
}

/** The first page of a tab. `Memory` has its own pages in `bot-panel-host.tsx`. */
export const BOT_TABS: Record<Exclude<BotPanelView, "memory">, ComponentType<BotPageProps>> = {
  profile: ({ bot, open, navigate }) => (
    <ProfileTab
      bot={bot}
      onDrill={(view) => open("profile", { view })}
      onDelete={() => open("profile", { delete: "1" })}
      onOpenRoutines={() => navigate(`/routines?bot=${encodeURIComponent(bot.slug)}`)}
    />
  ),
  policy: ({ bot, custom, open }) => (
    <PolicyTab
      bot={bot}
      custom={custom}
      onModeChange={(on) => open("policy", on ? { mode: "custom" } : {})}
      onRuns={() => open("policy", { view: "runs" })}
    />
  ),
};

/** The pages behind the rows of a tab. To add a page, add its name to `bot-route.ts` and an entry here. */
export const BOT_PAGES: Record<ProfileView | "runs", BotPage> = {
  models: {
    title: "Models",
    Page: ({ bot, open, openSettings }) => (
      <BotModelsView
        bot={bot}
        onComputers={() => open("profile", { view: "computers" })}
        onAddProvider={() => openSettings("models", { add: "provider" })}
        onOpenProvider={(provider) => openSettings("models", { provider })}
      />
    ),
  },
  apps: {
    title: "Apps",
    Page: ({ bot, app: openApp, open, openSettings }) =>
      openApp ? (
        <BotAppView key={openApp} bot={bot} toolkit={openApp} onManage={() => openSettings("apps", { app: openApp })} />
      ) : (
        <BotAppsView
          bot={bot}
          onAccounts={(toolkit) => open("profile", { view: "apps", botApp: toolkit })}
          onMore={() => openSettings("apps")}
          onApp={(app) => openSettings("apps", { app })}
          onMcp={(mcp) => openSettings("apps", { mcp })}
        />
      ),
  },
  skills: {
    title: "Skills",
    Page: ({ bot, openSettings }) => <BotSkillsView bot={bot} onMore={() => openSettings("skills")} />,
  },
  computers: {
    title: "Computers",
    Page: ({ bot, openSettings }) => (
      <BotComputer bot={bot.slug} botName={bot.name} onConnectComputer={() => openSettings("computers")} />
    ),
  },
  runs: { title: "Runs", Page: ({ bot }) => <RunsView bot={bot} /> },
};
