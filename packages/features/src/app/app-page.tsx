import { useDesk, usePlatform, useSignOut, useUsage } from "@duckbot/data";
import {
  AppShell,
  AppSidebar,
  PLATFORM,
  UsageRingButton,
  UserMenu,
  toast,
  useIsMobile,
  type SidebarDestination,
} from "@duckbot/ui";
import { useFeaturesConfig } from "./config";
import { useState, type ReactNode } from "react";
import { useNavigation, useSearchUpdater } from "../navigation";
import { botFromPath, isBotPanelOpen } from "../screens/bot/bot-route";
import { BotPanelOverlay, OverlayBridge, SettingsOverlay } from "./hosts";
import { useLastConversation, useSidebarRows } from "../screens/bots/contacts";
import { NewOverlay } from "../screens/bots/new-dialog";
import { useOpenDesk } from "../screens/desk/desk-filter";
import { useSession } from "./session";

export interface AppPageProps {
  /** The active main destination in the sidebar. */
  active?: SidebarDestination;
  topBar?: ReactNode;
  composer?: ReactNode;
  /** Overrides the Bot Panel host (for example a Thread Panel). */
  rightPanel?: ReactNode;
  children: ReactNode;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? `${parts[0]![0]}${parts[parts.length - 1]![0]}` : (parts[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

function timeLabel(date: Date): string {
  return date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

function UsageSlot() {
  const usage = useUsage(1);
  const rows = usage.data?.bots.runs ?? [];
  const runs = rows.reduce((n, r) => n + r.runs, 0);
  const updated = usage.dataUpdatedAt ? timeLabel(new Date(usage.dataUpdatedAt)) : null;
  const botLines = [`${runs} ${runs === 1 ? "run" : "runs"} today${updated ? ` · Updated ${updated}` : ""}`];
  // Phase 1 default Run limit: 50 Runs per day (Bot Panel `Runs`).
  return <UsageRingButton ringLimits={[Math.min(1, runs / 50)]} botLines={botLines} />;
}

function UserSlot() {
  const nav = useNavigation();
  const session = useSession();
  const signOut = useSignOut();
  const setSearch = useSearchUpdater();
  const user = session.me?.user;
  if (!user) return null;
  return (
    <UserMenu
      name={user.name}
      email={user.email}
      initials={initials(user.name)}
      onAccount={() => setSearch({ settings: "account" })}
      onNotifications={() => setSearch({ settings: "account" }, { hash: "notifications" })}
      onLogOut={() =>
        signOut.mutate(undefined, {
          onSuccess: () => nav.navigate("/sign-in", { replace: true }),
          onError: () => toast.error("Could not log out. Try again."),
        })
      }
    />
  );
}

/** The one sidebar: main destinations, conversations, Apps, the User Menu, Usage and Settings. */
function Sidebar({ active }: { active?: SidebarDestination }) {
  const platform = usePlatform();
  const nav = useNavigation();
  const { storage, desktopSidebar } = useFeaturesConfig();
  const [open, setOpen] = useState(() => storage.get("sidebar.collapsed") !== "1");
  const setSearch = useSearchUpdater();
  const rows = useSidebarRows();
  const openLastConversation = useLastConversation();
  const openDesk = useOpenDesk();
  const desk = useDesk();
  const mobile = platform.kind === "mobile";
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
      onNavigate={(to) => {
        if (to === "chats" && !mobile) void openLastConversation();
        else if (to === "desk") openDesk();
        else nav.navigate(to === "chats" ? "/chat" : `/${to}`);
      }}
      deskCount={desk.data?.needsYou.length}
      pinned={rows.pinned}
      recent={rows.recent}
      onNew={(kind) => setSearch({ new: kind })}
      onConnectApps={() => setSearch({ settings: "apps" })}
      user={<UserSlot />}
      usage={<UsageSlot />}
      onOpenSettings={() => setSearch({ settings: narrow ? "" : "account" })}
    />
  );
}

/** Mobile chat list. The same sidebar also opens in the drawer. */
export function ChatListScreen() {
  return (
    <OverlayBridge>
      <AppShell sidebar={null} topBar={false}>
        <Sidebar active="chats" />
      </AppShell>
      <SettingsOverlay />
      <NewOverlay />
    </OverlayBridge>
  );
}

/**
 * Signed-in page shell for every Surface: sidebar, Top Bar, content, Composer area, the
 * 400 px right panel (Bot Panel host), and the Settings Modal host. Desk, Tasks and Routines use it too.
 */
export function AppPage({ active, topBar, composer, rightPanel, children }: AppPageProps) {
  const nav = useNavigation();
  const web = (PLATFORM as string) === "web";
  const botPanelOpen =
    isBotPanelOpen(new URLSearchParams(nav.search as Record<string, string>)) && botFromPath(nav.pathname) !== null;
  // In the mobile app it is a drawer. A right panel covers the full screen there.
  const botPanel = botPanelOpen && rightPanel == null ? <BotPanelOverlay /> : null;
  return (
    <OverlayBridge>
      <AppShell
        sidebar={<Sidebar active={active} />}
        topBar={topBar}
        composer={composer}
        rightPanel={rightPanel ?? (web ? botPanel : null)}
      >
        {children}
      </AppShell>
      {web ? null : botPanel}
      <SettingsOverlay />
      <NewOverlay />
    </OverlayBridge>
  );
}
