import { useBots, usePlatform, useSignOut, useUsage } from "@duckbot/data";
import {
  AppShell,
  AppSidebar,
  ContactsPanel,
  Rail,
  UsageRingButton,
  UserMenu,
  toast,
  type RailDestination,
} from "@duckbot/ui";
import { useFeaturesConfig } from "./config";
import { useState, type ReactNode } from "react";
import { useNavigation, useSearchUpdater } from "../navigation";
import { botFromPath, isBotPanelOpen } from "../screens/bot/bot-route";
import { BotPanelOverlay, OverlayBridge, SettingsOverlay } from "./hosts";
import { useContactsSections } from "../screens/bots/contacts";
import { NewOverlay } from "../screens/bots/new-dialog";
import { homePath, useSession } from "./session";

export interface AppPageProps {
  /** Highlighted Rail item. */
  active?: RailDestination;
  /** Chat pages: the identity pill of the open Bot (Contacts Panel highlights it). */
  activeBot?: string;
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
  const rows = usage.data?.bots.rows ?? [];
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

/** Rail + Contacts Panel: the pinned Chief of Staff tile, then Bots, Groups and Channels (M5/M6, I1). */
function Sidebar({ active, activeBot }: { active?: RailDestination; activeBot?: string }) {
  const platform = usePlatform();
  const nav = useNavigation();
  const session = useSession();
  const { storage, desktopSidebar } = useFeaturesConfig();
  const [collapsed, setCollapsed] = useState(() => storage.get("sidebar.collapsed") === "1");
  function collapse(value: boolean) {
    setCollapsed(value);
    storage.set("sidebar.collapsed", value ? "1" : "0");
  }
  const bots = useBots();
  const setSearch = useSearchUpdater();
  const list = bots.data ?? session.me?.bots ?? [];
  const pinned = list
    .filter((b) => b.role === "chief-of-staff")
    .map((b) => ({
      id: b.slug,
      label: b.name,
      characters: [b.character ?? "chief-of-staff"] as const,
      active: activeBot === b.slug,
      onSelect: () => nav.navigate(`/chat/${b.slug}`),
    }));
  const sections = useContactsSections();
  const go = (to: RailDestination) => {
    const chats = platform.kind === "mobile" ? "/chat" : homePath(session.me);
    nav.navigate(to === "chats" ? chats : `/${to}`);
  };
  return (
    <AppSidebar
      desktop={desktopSidebar}
      onToggle={() => collapse(!collapsed)}
      rail={
        <Rail
          active={active}
          onExpand={!desktopSidebar && collapsed ? () => collapse(false) : undefined}
          onNavigate={go}
          usage={<UsageSlot />}
          onOpenSettings={() => setSearch({ settings: platform.kind === "mobile" ? "" : "account" })}
          user={<UserSlot />}
        />
      }
      panel={
        collapsed ? null : (
          <ContactsPanel
            onCollapse={desktopSidebar ? undefined : () => collapse(true)}
            title="Chats"
            pinned={pinned}
            sections={sections}
            onConnectApps={() => setSearch({ settings: "apps" })}
            onNew={() => setSearch({ new: "bot" })}
          />
        )
      }
    />
  );
}

/** Mobile chat list. The same Contacts Panel also opens in the drawer. */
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
 * Signed-in page shell for every Surface: sidebar, Quiet-pill Top Bar, content, Composer area, the
 * 400 px right panel (Bot Panel host), and the Settings Modal host. Desk, Tasks and Routines use it too.
 */
export function AppPage({ active, activeBot, topBar, composer, rightPanel, children }: AppPageProps) {
  const nav = useNavigation();
  // Only an open panel is a right panel: mobile covers the screen with any panel it gets.
  const botPanelOpen =
    isBotPanelOpen(new URLSearchParams(nav.search as Record<string, string>)) && botFromPath(nav.pathname) !== null;
  return (
    <OverlayBridge>
      <AppShell
        sidebar={<Sidebar active={active} activeBot={activeBot} />}
        topBar={topBar}
        composer={composer}
        blurMain={botPanelOpen && rightPanel == null}
        rightPanel={rightPanel ?? (botPanelOpen ? <BotPanelOverlay /> : null)}
      >
        {children}
      </AppShell>
      <SettingsOverlay />
      <NewOverlay />
    </OverlayBridge>
  );
}
