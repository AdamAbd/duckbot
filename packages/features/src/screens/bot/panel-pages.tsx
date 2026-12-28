import { useMe } from "@duckbot/data";
import type { Bot } from "@duckbot/domain";
import type { BotPanelView } from "@duckbot/ui";
import type { ComponentType } from "react";
import { BotComputer } from "../computer/bot-computer";
import type { botPanelParams, ProfileView } from "./bot-route";
import { BotAppsView } from "./pages/apps";
import { BotModelsView } from "./pages/models";
import { PolicyTab } from "./pages/policy";
import { ProfileTab } from "./pages/profile";
import { RunsView } from "./pages/runs";
import { BotSkillsView } from "./pages/skills";

export interface BotPageProps {
  bot: Bot;
  /** From `&mode=`. `null`: the saved Mode. */
  advanced: boolean | null;
  /** Open a tab of this panel, or one of its pages with `{ view }`. */
  open: (tab: BotPanelView, extra?: Parameters<typeof botPanelParams>[1]) => void;
  /** Open Settings above the panel. */
  openSettings: (tab: "apps" | "skills" | "computers") => void;
  navigate: (href: string) => void;
}

export interface BotPage {
  title: string;
  Page: ComponentType<BotPageProps>;
}

function Runs({ bot }: BotPageProps) {
  return <RunsView bot={bot} timezone={useMe().data?.user.timezone ?? "UTC"} />;
}

/** The first page of a tab. `Memory` has its own pages in `bot-panel-host.tsx`. */
export const BOT_TABS: Record<Exclude<BotPanelView, "memory">, ComponentType<BotPageProps>> = {
  profile: ({ bot, open, navigate }) => (
    <ProfileTab
      bot={bot}
      onDrill={(view) => open("profile", { view })}
      onOpenRoutines={() => navigate(`/routines?bot=${encodeURIComponent(bot.slug)}`)}
    />
  ),
  policy: ({ bot, advanced, open }) => (
    <PolicyTab
      bot={bot.slug}
      advanced={advanced}
      onModeChange={(on) => open("policy", on ? { mode: "advanced" } : {})}
      onRuns={() => open("policy", { view: "runs" })}
    />
  ),
};

/** The pages behind the rows of a tab. To add a page, add its name to `bot-route.ts` and an entry here. */
export const BOT_PAGES: Record<ProfileView | "runs", BotPage> = {
  models: {
    title: "Models",
    Page: ({ bot, open }) => <BotModelsView bot={bot} onComputers={() => open("profile", { view: "computers" })} />,
  },
  apps: {
    title: "Apps",
    Page: ({ bot, openSettings }) => <BotAppsView bot={bot} onMore={() => openSettings("apps")} />,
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
  runs: { title: "Runs", Page: Runs },
};
