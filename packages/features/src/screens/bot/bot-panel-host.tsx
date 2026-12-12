import { useBotSettings, useBots, useMe } from "@duckbot/data";
import { BotPanel, Box, PLATFORM, Text, type BotPanelView, type DuckCharacter } from "@duckbot/ui";
import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { useOverlayNavigation } from "../settings/navigation";
import { settingsParams } from "../settings/settings-route";
import { BotComputer } from "../computer/bot-computer";
import { LoadingRows } from "../settings/parts";
import {
  BOT_PANEL_PARAMS,
  botFromPath,
  botPanelParams,
  closedBotPanelParams,
  resolveBotPanel,
  type MemoryDrill,
} from "./bot-route";
import { BotAppsView, BotSkillsView, BrainView, MemoryTab, PolicyTab, ProfileTab, RunsView } from "./pages";
import { policySummary } from "./policy-model";

const CHARACTERS: readonly DuckCharacter[] = ["chief-of-staff", "code-bot", "research-bot"];

export function characterFor(slug: string): DuckCharacter {
  return (CHARACTERS as readonly string[]).includes(slug) ? (slug as DuckCharacter) : "chief-of-staff";
}

const DRILL_TITLES = { brain: "Brain", apps: "Apps", skills: "Skills", computer: "Computer", runs: "Runs" } as const;
const MEMORY_TITLES: Record<MemoryDrill, string> = {
  profile: "About you",
  "long-term": "Long-term memory",
  changes: "Changes",
  activity: "Activity log",
  export: "Export memory",
};

export interface BotPanelHostProps {
  /** Bot slug. Default: from `/chat/<bot>`. */
  bot?: string;
  /**
   * Memory screens (another agent owns them). Called for `?panel=memory&view=<drill>` and
   * `&export=memory`. Without it the drill shows a short placeholder.
   */
  renderMemory?: (drill: MemoryDrill, bot: string) => ReactNode;
}

/**
 * The 400 px Bot Panel (lane J), addressed by `?panel=` on `/chat/<bot>` (routes.md). Mount it in
 * the chat layout next to the thread, never together with the Thread Panel (the shell must not open
 * `?thread=` and `?panel=` at once). Esc closes it and focus returns to where it was.
 */
export function BotPanelHost({ bot: botProp, renderMemory }: BotPanelHostProps) {
  const nav = useOverlayNavigation();
  const slug = botProp ?? botFromPath(nav.pathname);
  const state = resolveBotPanel(nav.search);
  const open = state !== null && slug !== null;
  if (!open) return null;
  return <OpenPanel slug={slug} renderMemory={renderMemory} />;
}

function OpenPanel({ slug, renderMemory }: { slug: string; renderMemory?: BotPanelHostProps["renderMemory"] }) {
  const nav = useOverlayNavigation();
  const state = resolveBotPanel(nav.search)!;
  const bots = useBots();
  const me = useMe();
  const settings = useBotSettings(slug);
  const bot = bots.data?.find((b) => b.slug === slug);
  const ref = useRef<HTMLDivElement>(null);

  // Web: focus moves into the panel on open and back to the opener on close.
  useEffect(() => {
    if ((PLATFORM as string) !== "web" || typeof document === "undefined") return;
    const opener = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  const set = useCallback((update: Record<string, string | null>) => nav.setParams(update), [nav]);
  const close = useCallback(() => nav.setParams(closedBotPanelParams()), [nav]);
  const back = useCallback(
    () =>
      set({
        ...Object.fromEntries(BOT_PANEL_PARAMS.map((k) => [k, null])),
        panel: state.tab,
        mode: nav.search.get("mode"),
      }),
    [set, state.tab, nav.search],
  );

  let drillTitle: string | null = null;
  let body: ReactNode;
  if (!bot) {
    body = <LoadingRows rows={4} />;
  } else if (state.tab === "profile") {
    switch (state.drill) {
      case "brain":
        body = <BrainView bot={bot} />;
        break;
      case "apps":
        body = <BotAppsView bot={bot} onMore={() => set(settingsParams({ page: "apps", q: "" }))} />;
        break;
      case "skills":
        body = <BotSkillsView bot={bot} onMore={() => set(settingsParams({ page: "skills" }))} />;
        break;
      case "computer":
        body = (
          <BotComputer
            bot={bot.slug}
            botName={bot.name}
            onConnectComputer={() => set(settingsParams({ page: "computers", pair: false }))}
          />
        );
        break;
      default:
        body = (
          <ProfileTab
            bot={bot}
            onDrill={(view) => set(botPanelParams("profile", { view }))}
            onOpenRoutines={() => nav.navigate(`/routines?bot=${encodeURIComponent(bot.slug)}`)}
          />
        );
    }
    if (state.drill) drillTitle = DRILL_TITLES[state.drill];
  } else if (state.tab === "policy") {
    if (state.drill === "runs") {
      drillTitle = DRILL_TITLES.runs;
      body = <RunsView bot={bot} timezone={me.data?.user.timezone ?? "UTC"} />;
    } else {
      body = (
        <PolicyTab
          bot={bot.slug}
          advanced={state.advanced}
          onModeChange={(advanced) => set(botPanelParams("policy", advanced ? { mode: "advanced" } : {}))}
          onRuns={() => set(botPanelParams("policy", { view: "runs" }))}
        />
      );
    }
  } else if (state.drill) {
    drillTitle = MEMORY_TITLES[state.drill];
    body = renderMemory ? (
      renderMemory(state.drill, bot.slug)
    ) : (
      <Text className="text-sm text-muted-foreground">This part of Memory opens here soon.</Text>
    );
  } else {
    body = (
      <MemoryTab
        onOpen={(view) =>
          set(view === "export" ? botPanelParams("memory", { export: "memory" }) : botPanelParams("memory", { view }))
        }
      />
    );
  }

  return (
    <Box
      ref={ref}
      tabIndex={-1}
      className="flex h-full flex-row outline-none"
      data-testid="bot-panel"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        e.preventDefault();
        if (drillTitle) back();
        else close();
      }}
    >
      <BotPanel
        bot={bot?.name ?? ""}
        character={characterFor(slug)}
        status={settings.data ? policySummary(settings.data.policy) : undefined}
        view={state.tab as BotPanelView}
        onViewChange={(view) => set(botPanelParams(view))}
        drillIn={drillTitle ? { title: drillTitle, onBack: back } : undefined}
        onClose={close}
      >
        {body}
      </BotPanel>
    </Box>
  );
}
