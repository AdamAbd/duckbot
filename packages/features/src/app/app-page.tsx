import { usePageIntent, useDesk, useUsageRing } from "@duckbot/data";
import {
  AppShell,
  AppSidebar,
  MobileAccountButton,
  MobileCreateMenu,
  MobileTabBar,
  PLATFORM,
  TopBar,
  UsageRingButton,
  UserMenu,
  useIsMobile,
  type SidebarDestination,
} from "@duckbot/ui";
import { useFeaturesConfig, useUserText } from "./config";
import { useAccountPictureUrl } from "./account-picture";
import { initials } from "./initials";
import { memo, useMemo, useState, type ReactNode } from "react";
import { useNavigation, useSearchUpdater } from "../navigation";
import { botFromPath, isBotPanelOpen } from "../screens/bot/bot-route";
import { BotPanelOverlay, OverlayBridge, SettingsOverlay } from "./hosts";
import { useLastConversation, useSidebarRows } from "../screens/bots/contacts";
import { NewOverlay } from "../screens/bots/new-dialog";
import { useLogOut } from "../screens/settings/unsaved";
import { savedDeskFilter, useOpenDesk } from "../screens/desk/desk-filter";
import { dayKey, mondayOf, routineWeek, useTimezone } from "../screens/desk/shared";
import { agentLimits, useUsageClock } from "../screens/settings/pages/usage-limits";
import { useUsageDay } from "../screens/settings/pages/usage";
import { useSession } from "./session";

export interface AppPageProps {
  /** The active main destination in the sidebar. */
  active?: SidebarDestination;
  topBar?: ReactNode;
  composer?: ReactNode;
  /** The Top Bar has Back, so the mobile page has no tab bar. A conversation (`chats`) never has one. */
  hasBack?: boolean;
  /** Overrides the Bot Panel host (for example a Thread Panel). */
  rightPanel?: ReactNode;
  children: ReactNode;
}

export function UsageSlot() {
  const usage = useUsageRing();
  const timezone = useTimezone();
  const setSearch = useSearchUpdater();
  const part = usage.data?.codingAgents;
  const today = usage.data?.bots;
  useUsageDay(today?.days.at(-1), timezone, usage.refetch);
  const now = useUsageClock(part?.snapshots ?? [], timezone);
  const agents = part ? agentLimits(part, now) : [];
  // Show up to three current limits, with the least remaining allowance first.
  const remaining = agents
    .flatMap(({ limits }) => limits.flatMap(({ state }) => (state.kind === "left" ? [state.left / 100] : [])))
    .sort((a, b) => a - b);
  const runLimits =
    today?.runs.flatMap(({ runs, runsPerDay }) => (runsPerDay ? [Math.max(0, 1 - runs / runsPerDay)] : [])) ?? [];
  // A day without Runs has the full allowance, so the ring is full. An empty ring means that nothing is left.
  if (today && today.runs.length === 0) runLimits.push(1);
  return (
    <UsageRingButton
      ringLimits={remaining.length ? remaining : runLimits.sort((a, b) => a - b)}
      onClick={() => setSearch({ settings: "usage" })}
    />
  );
}

function UserSlot() {
  const nav = useNavigation();
  const session = useSession();
  const setSearch = useSearchUpdater();
  const { logOut, question } = useLogOut(() => nav.navigate("/sign-in", { replace: true }));
  const picture = useAccountPictureUrl();
  const user = session.me?.user;
  if (!user) return null;
  return (
    <>
      <UserMenu
        name={user.name}
        email={user.email}
        initials={initials(user.name)}
        picture={picture}
        onAdmin={session.me?.canAdmin && !session.error ? () => nav.navigate("/admin") : undefined}
        onAccount={() => setSearch({ settings: "account" })}
        onNotifications={() => setSearch({ settings: "notifications" })}
        onLogOut={logOut}
      />
      {question}
    </>
  );
}

function useDestinationIntent(mobile: boolean) {
  const intent = usePageIntent();
  const tz = useTimezone();
  const user = useUserText();
  return (to: SidebarDestination) => {
    if (to === "desk") intent("/desk", savedDeskFilter(user, mobile));
    if (to === "tasks") intent("/tasks");
    if (to === "routines") intent("/routines", routineWeek(mondayOf(dayKey(new Date(), tz)), tz));
    if (to === "chats" && mobile) intent("/chat");
  };
}

/** The one sidebar of web and Desktop: main destinations, conversations, Apps, the User Menu, Usage and Settings. */
const Sidebar = memo(function Sidebar({ active }: { active?: SidebarDestination }) {
  const nav = useNavigation();
  const { storage, desktopSidebar } = useFeaturesConfig();
  const [open, setOpen] = useState(() => storage.get("sidebar.collapsed") !== "1");
  const setSearch = useSearchUpdater();
  const rows = useSidebarRows();
  const destination = useDestinationIntent(false);
  const last = useLastConversation();
  const openDesk = useOpenDesk();
  const desk = useDesk();
  // A narrow web window has the same Settings list as the mobile app.
  const narrow = useIsMobile();
  return (
    <AppSidebar
      desktop={desktopSidebar}
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        storage.set("sidebar.collapsed", value ? "0" : "1");
      }}
      active={active}
      onIntent={(to) => (to === "chats" ? last.preload() : destination(to))}
      onNavigate={(to) => {
        if (to === "chats") void last.open();
        else if (to === "desk") openDesk();
        else nav.navigate(`/${to}`);
      }}
      deskCount={desk.data?.needsYou.length}
      pinned={rows.pinned}
      pending={rows.pending}
      recent={rows.recent}
      onNew={(kind) => setSearch({ new: kind })}
      onConnectApps={() => setSearch({ settings: "apps" })}
      user={<UserSlot />}
      usage={<UsageSlot />}
      onOpenSettings={() => setSearch({ settings: narrow ? "" : "account" })}
    />
  );
});

const CHAT_SEARCH = "/chat?search=1";

/** The mobile tab bar. Each press goes through the navigation, so text that is not saved asks first. */
function Tabs({ active }: { active?: SidebarDestination }) {
  const nav = useNavigation();
  const destination = useDestinationIntent(true);
  const openDesk = useOpenDesk({ mobile: true });
  const desk = useDesk();
  return (
    <MobileTabBar
      onIntent={destination}
      active={active}
      onNavigate={(to) => {
        if (to === "desk") openDesk();
        else nav.navigate(to === "chats" ? "/chat" : `/${to}`);
      }}
      deskCount={desk.data?.needsYou.length}
      onSearch={() => nav.navigate(CHAT_SEARCH)}
    />
  );
}

/** The mobile avatar opens the Settings list: Account, Usage, all other tabs, and Log out. */
function Account() {
  const session = useSession();
  const setSearch = useSearchUpdater();
  const picture = useAccountPictureUrl();
  const user = session.me?.user;
  return user ? (
    <MobileAccountButton
      initials={initials(user.name)}
      picture={picture}
      onSelect={() => setSearch({ settings: "" })}
    />
  ) : null;
}

/** On web and Desktop, the sidebar does this. */
function RememberConversation() {
  useLastConversation();
  return null;
}

/** Mobile `/chat`: the conversations, and the `+` menu. `?search` shows the search field. */
export function ChatListScreen() {
  const nav = useNavigation();
  const setSearch = useSearchUpdater();
  const rows = useSidebarRows();
  return (
    <OverlayBridge>
      <AppShell
        sidebar={null}
        account={<Account />}
        tabBar={<Tabs active="chats" />}
        topBar={
          <TopBar
            title="Chats"
            actions={
              <MobileCreateMenu
                onNew={(kind) => setSearch({ new: kind })}
                onConnectApps={() => setSearch({ settings: "apps" })}
              />
            }
          />
        }
      >
        <AppSidebar
          pinned={rows.pinned}
          pending={rows.pending}
          recent={rows.recent}
          searching={nav.search["search"] !== undefined}
          onCloseSearch={() => setSearch({ search: undefined })}
        />
      </AppShell>
      <SettingsOverlay />
      <NewOverlay />
    </OverlayBridge>
  );
}

/**
 * Signed-in page shell for every Surface: sidebar or mobile tab bar, Top Bar, content, Composer area, the
 * 400 px right panel (Bot Panel host), and the Settings Modal host. Desk, Tasks and Routines use it too.
 */
export function AppPage({ active, topBar, composer, hasBack = false, rightPanel, children }: AppPageProps) {
  const nav = useNavigation();
  const web = (PLATFORM as string) === "web";
  const userId = useSession().me?.user.id;
  const sidebar = useMemo(
    () =>
      web ? (
        <OverlayBridge key={userId}>
          <Sidebar active={active} />
        </OverlayBridge>
      ) : null,
    [active, userId, web],
  );
  const conversation = active === "chats";
  const botPanelOpen =
    isBotPanelOpen(new URLSearchParams(nav.search as Record<string, string>)) && botFromPath(nav.pathname) !== null;
  // In the mobile app it is a drawer. A right panel covers the full screen there.
  const botPanel = botPanelOpen && rightPanel == null ? <BotPanelOverlay /> : null;
  return (
    <OverlayBridge>
      <AppShell
        sidebar={sidebar}
        account={web ? undefined : <Account />}
        tabBar={web || conversation || hasBack ? undefined : <Tabs active={active} />}
        // A Group or a Channel has no Top Bar while it loads. The mobile page always needs Back.
        topBar={topBar ?? (web || !conversation ? undefined : <TopBar onBack={() => nav.navigate("/chat")} />)}
        composer={composer}
        rightPanel={rightPanel ?? (web ? botPanel : null)}
      >
        {children}
      </AppShell>
      {web ? null : botPanel}
      {!web && conversation ? <RememberConversation /> : null}
      <SettingsOverlay />
      <NewOverlay />
    </OverlayBridge>
  );
}
