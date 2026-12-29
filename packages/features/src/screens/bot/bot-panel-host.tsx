import { useBots } from "@duckbot/data";
import {
  ActionDialog,
  BotPanel,
  Drawer,
  DrawerContent,
  DrawerTitle,
  InlineEmpty,
  PLATFORM,
  Text,
  useIsMobile,
  type BotPanelProps,
} from "@duckbot/ui";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { LoadFailure } from "../desk/load-failure";
import { useOverlayNavigation } from "../settings/navigation";
import { LoadingRows } from "../settings/parts";
import { settingsParams } from "../settings/settings-route";
import { UnsavedPlace } from "../settings/unsaved";
import {
  BOT_PANEL_PARAMS,
  botFromPath,
  botPanelParams,
  closedBotPanelParams,
  resolveBotPanel,
  type MemoryDrill,
} from "./bot-route";
import { DeleteBotDialog } from "./delete-bot-dialog";
import { MemoryTab } from "./pages/memory";
import { BOT_PAGES, BOT_TABS, type BotPageProps } from "./panel-pages";

const MEMORY_TITLES: Record<MemoryDrill, string> = {
  profile: "About you",
  "long-term": "Long-term memory",
  changes: "Memory changes",
  activity: "Activity log",
  export: "Export memory",
};

/** Settings also uses `app`, and the page of one App has no text to lose. */
const UNSAVED_PLACE = BOT_PANEL_PARAMS.filter((name) => name !== "app");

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
 * The Bot Panel, addressed by `?panel=` on `/chat/<bot>` (routes.md): 400 px beside the chat, and a drawer on a phone.
 * Never together with the Thread Panel (the shell must not open `?thread=` and `?panel=` at once). Escape goes back
 * from a page, then closes the panel. `panel-pages.tsx` has the list of its pages.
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
  const bot = bots.data?.find((b) => b.slug === slug);
  const phone = useIsMobile();

  const set = useCallback((update: Record<string, string | null>) => nav.setParams(update), [nav]);
  const close = useCallback(() => nav.setParams(closedBotPanelParams()), [nav]);
  const back = useCallback(
    () =>
      set({
        ...Object.fromEntries(BOT_PANEL_PARAMS.map((k) => [k, null])),
        panel: state.tab,
        // Back from one App goes to the list of Apps.
        view: state.tab === "profile" && state.app ? "apps" : null,
        mode: nav.search.get("mode"),
      }),
    [set, state, nav.search],
  );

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
      ) : bots.data ? (
        <InlineEmpty title="This Bot is gone" description="Choose another Bot in Chat." />
      ) : (
        <LoadingRows rows={4} />
      );
  } else if (state.tab !== "memory") {
    const page = state.drill ? BOT_PAGES[state.drill] : null;
    const Page = page?.Page ?? BOT_TABS[state.tab];
    const props: BotPageProps = {
      bot,
      custom: state.tab === "policy" && state.custom,
      app: state.tab === "profile" ? state.app : undefined,
      open: (tab, extra) => set(botPanelParams(tab, extra)),
      openSettings: (tab, params) => set(settingsParams(tab, params)),
      navigate: nav.navigate,
    };
    drillTitle = page?.title ?? null;
    // Another Bot is another page: nothing of the last Bot stays.
    body = <Page key={bot.slug} {...props} />;
  } else if (state.drill && state.drill !== "export" && !phone) {
    drillTitle = MEMORY_TITLES[state.drill];
    body = memoryView(state.drill);
  } else {
    body = (
      <MemoryPages
        bot={bot.slug}
        drill={memory}
        phone={phone}
        onBack={back}
        open={set}
        view={renderMemory ? memoryView : null}
      />
    );
  }

  const name = bot?.name ?? "Bot settings";
  const panel: BotPanelProps = {
    bot: name,
    character: bot?.character ?? "chief-of-staff",
    view: state.tab,
    onViewChange: (view) => set(botPanelParams(view)),
    ...(drillTitle ? { drillIn: { title: drillTitle, onBack: back } } : {}),
    children: (
      <>
        <UnsavedPlace value={UNSAVED_PLACE}>{body}</UnsavedPlace>
        {/* It stays when the list loses the Bot, so that a failure stays visible. */}
        {state.tab === "profile" && !state.drill ? (
          <DeleteBotDialog
            key={slug}
            bot={bot}
            open={nav.search.get("delete") === "1"}
            onClose={() => nav.setParams({ delete: null }, { replace: true })}
            onDeleted={() => nav.setParams(closedBotPanelParams(), { replace: true })}
          />
        ) : null}
      </>
    ),
  };
  if (!phone) return <BotPanel {...panel} onClose={close} onEscape={drillTitle ? back : close} />;
  const web = (PLATFORM as string) === "web";
  return (
    <Drawer
      open
      onOpenChange={(open: boolean) => {
        if (open) return;
        // A Memory page above the panel closes first. In the mobile app, Back of the phone also comes here.
        if ((memory && !drillTitle) || (drillTitle && !web)) back();
        else close();
      }}
    >
      <DrawerContent
        aria-describedby={undefined}
        className={web ? "h-[92dvh] data-[vaul-drawer-direction=bottom]:max-h-[92dvh]" : "h-[92%]"}
        onEscapeKeyDown={(event: { preventDefault(): void }) => {
          if (!drillTitle) return;
          event.preventDefault();
          back();
        }}
      >
        {web ? <DrawerTitle className="sr-only">{drillTitle ?? name}</DrawerTitle> : null}
        <BotPanel {...panel} className={web ? "h-auto min-h-0 w-full flex-1 border-0 bg-transparent" : undefined} />
      </DrawerContent>
    </Drawer>
  );
}

/** The tab `Memory`, with the pages that open above it. */
function MemoryPages({
  bot,
  drill,
  phone,
  onBack,
  open,
  view,
}: {
  bot: string;
  drill: MemoryDrill | null;
  phone: boolean;
  onBack: () => void;
  open: (update: Record<string, string | null>) => void;
  view: ((drill: MemoryDrill, shown?: boolean) => ReactNode) | null;
}) {
  // After the panel. If both drawers open at once from a link, Escape goes to the wrong one.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const shown = ready ? drill : null;
  return (
    <>
      <MemoryTab
        bot={bot}
        onOpen={(to) =>
          open(
            to === "export" ? botPanelParams("memory", { export: "memory" }) : botPanelParams("memory", { view: to }),
          )
        }
      />
      {/* A dialog, and a drawer on a phone. It stays mounted: if not, Escape also closes the panel. */}
      {view?.("export", shown === "export")}
      {phone && view ? (
        <MemoryDrawer drill={shown === "export" ? null : shown} onClose={onBack}>
          {view}
        </MemoryDrawer>
      ) : null}
    </>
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
