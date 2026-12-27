import { useBotSettings, useBots, useMe } from "@duckbot/data";
import {
  ActionDialog,
  BotPanel,
  Box,
  PLATFORM,
  Text,
  Sheet,
  SheetContent,
  SheetTitle,
  useIsMobile,
  type BotPanelView,
} from "@duckbot/ui";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { useOverlayNavigation } from "../settings/navigation";
import { settingsParams } from "../settings/settings-route";
import { BotComputer } from "../computer/bot-computer";
import { LoadFailure } from "../desk/load-failure";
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

const DRILL_TITLES = { brain: "Brain", apps: "Apps", skills: "Skills", computer: "Computer", runs: "Runs" } as const;
const MEMORY_TITLES: Record<MemoryDrill, string> = {
  profile: "About you",
  "long-term": "Long-term memory",
  changes: "Memory changes",
  activity: "Activity log",
  export: "Export memory",
};

export interface BotPanelHostProps {
  /** Bot slug. Default: from `/chat/<bot>`. */
  bot?: string;
  /**
   * Memory screens (another agent owns them). Called for `?panel=memory&view=<drill>` and
   * `&export=memory`. `open` is false for a dialog that is closed. Without it the drill shows a short placeholder.
   */
  renderMemory?: (drill: MemoryDrill, bot: string, open: boolean) => ReactNode;
}

/**
 * The 400 px Bot Panel (lane J), addressed by `?panel=` on `/chat/<bot>` (routes.md). Mount it in
 * a sheet over the chat, never together with the Thread Panel (the shell must not open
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
  const opener = useRef<HTMLElement | null>(null);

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

  const phone = useIsMobile();
  const memory = state.tab === "memory" ? state.drill : null;
  const memoryView = (drill: MemoryDrill, shown = true) =>
    renderMemory && bot ? (
      renderMemory(drill, bot.slug, shown)
    ) : (
      <Text className="text-sm text-muted-foreground">This part of Memory opens here soon.</Text>
    );

  let drillTitle: string | null = null;
  let body: ReactNode;
  if (!bot) {
    body =
      bots.isError || bots.isPaused ? (
        <LoadFailure subject="this Bot" onRetry={() => bots.refetch()} />
      ) : (
        <LoadingRows rows={4} />
      );
  } else if (state.tab === "profile") {
    switch (state.drill) {
      case "brain":
        body = <BrainView bot={bot} onComputer={() => set(botPanelParams("profile", { view: "computer" }))} />;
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
  } else if (state.drill && state.drill !== "export" && !phone) {
    drillTitle = MEMORY_TITLES[state.drill];
    body = memoryView(state.drill);
  } else {
    body = (
      <>
        <MemoryTab
          onOpen={(view) =>
            set(view === "export" ? botPanelParams("memory", { export: "memory" }) : botPanelParams("memory", { view }))
          }
        />
        {/* A dialog, and a drawer on a phone. It stays mounted: if not, Escape also closes the panel. */}
        {renderMemory ? memoryView("export", memory === "export") : null}
        {phone ? (
          <MemoryDrawer drill={memory === "export" ? null : memory} onClose={back}>
            {memoryView}
          </MemoryDrawer>
        ) : null}
      </>
    );
  }

  const panel = (
    <BotPanel
      bot={bot?.name ?? ""}
      character={bot?.character ?? "chief-of-staff"}
      status={settings.data ? policySummary(settings.data.policy) : undefined}
      view={state.tab as BotPanelView}
      onViewChange={(view) => set(botPanelParams(view))}
      drillIn={drillTitle ? { title: drillTitle, onBack: back } : undefined}
      onClose={close}
      className={(PLATFORM as string) === "web" ? "w-full! max-w-full border-l-0" : undefined}
    >
      {body}
    </BotPanel>
  );
  if ((PLATFORM as string) !== "web") return <Box className="flex h-full flex-row">{panel}</Box>;
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (open) return;
        // Escape or a press outside belongs to the Memory drawer or the export dialog above the panel.
        if (memory && !drillTitle) back();
        else close();
      }}
    >
      <SheetContent
        data-testid="bot-panel"
        transparentOverlay
        aria-describedby={undefined}
        showCloseButton={false}
        className="w-panel! max-w-full! gap-0 p-0"
        onOpenAutoFocus={() => {
          opener.current = document.activeElement as HTMLElement | null;
        }}
        onCloseAutoFocus={(event: { preventDefault(): void }) => {
          if (opener.current?.isConnected) {
            event.preventDefault();
            opener.current.focus();
          }
        }}
        onEscapeKeyDown={(event: { preventDefault(): void }) => {
          if (drillTitle) {
            event.preventDefault();
            back();
          }
        }}
      >
        <SheetTitle className="sr-only">{drillTitle ?? bot?.name ?? "Bot settings"}</SheetTitle>
        {panel}
      </SheetContent>
    </Sheet>
  );
}

/** On a phone, a Memory page is a drawer over the Memory tab: a grabber, and no ×. */
function MemoryDrawer({
  drill,
  onClose,
  children,
}: {
  drill: MemoryDrill | null;
  onClose: () => void;
  children: (drill: MemoryDrill) => ReactNode;
}) {
  // The last page stays while the drawer closes.
  const [last, setLast] = useState(drill);
  if (drill && drill !== last) setLast(drill);
  const shown = drill ?? last;
  if (!shown) return null;
  return (
    <ActionDialog
      open={drill !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={MEMORY_TITLES[shown]}
    >
      {children(shown)}
    </ActionDialog>
  );
}
