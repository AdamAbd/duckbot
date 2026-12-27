/** Full-screen gallery demos of mobile-only chrome: shell + sidebar drawer (L1/L2), Settings Sheet (M1), Bot settings (N1), Welcome (K2). */
import {
  AppShell,
  AppSidebar,
  AuthEmailForm,
  AuthLayout,
  BotPanel,
  Button,
  ChatMessage,
  ChatMessageFooter,
  ChatTurn,
  Composer,
  ContactsPanel,
  DeskCard,
  DockedApproval,
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  FilterBar,
  FilterSelect,
  GroupHeader,
  ListSection,
  MessageList,
  PageContent,
  PageHeader,
  Rail,
  SettingsModal,
  ThreadPanel,
  TopBar,
  UsageRingButton,
  UserMenu,
  WelcomeActions,
  WorkedTrace,
  type BotPanelView,
  type RailDestination,
  type SettingsTab,
} from "@duckbot/ui";
import { useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { SafeAreaView } from "../../../../packages/ui/src/lib/rn";
import { mentionItems, skillItems, steps } from "../../../../packages/ui/gallery/data";
import type { GallerySection } from "./frame";

function Sidebar({
  active,
  onNavigate,
  onOpenSettings,
}: {
  active: RailDestination;
  onNavigate?: (d: RailDestination) => void;
  onOpenSettings?: () => void;
}) {
  return (
    <AppSidebar
      rail={
        <Rail
          active={active}
          onNavigate={onNavigate}
          onOpenSettings={onOpenSettings}
          usage={
            <UsageRingButton
              ringLimits={[0.45, 0.2]}
              botLines={["450 requests · Updated 10:12"]}
              codingAgents={{
                desktopName: "Alex's MacBook",
                agentName: "Claude Code",
                limits: [{ label: "5-hour limit", used: 0.45, resets: "Resets at 14:30" }],
                checked: "Checked 10:12",
              }}
            />
          }
          user={<UserMenu name="Alex Adams" email="alex@example.com" initials="AA" />}
        />
      }
      panel={
        <ContactsPanel
          pinned={[
            { id: "cos", label: "Chief of Staff", characters: ["chief-of-staff"], active: true },
            { id: "launch", label: "Launch team", characters: ["code-bot", "research-bot"] },
            { id: "code", label: "Code Bot", characters: ["code-bot"], badge: 1 },
          ]}
          sections={[
            {
              label: "Bots",
              rows: [
                {
                  id: "r",
                  kind: "bot",
                  name: "Research Bot",
                  preview: "3 new sources on pricing",
                  characters: ["research-bot"],
                },
              ],
            },
            {
              label: "Groups",
              rows: [
                {
                  id: "w",
                  kind: "group",
                  name: "Weekly review",
                  preview: "Chief of Staff: Summary is ready",
                  characters: ["chief-of-staff", "code-bot"],
                  unread: true,
                },
              ],
            },
            {
              label: "Channels",
              rows: [
                { id: "p", kind: "channel", name: "pricing-desk", badge: 2, unread: true },
                { id: "i", kind: "channel", name: "inbox-triage" },
              ],
            },
          ]}
        />
      }
    />
  );
}

function SettingsDemo({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [tab, setTab] = useState<SettingsTab>("account");
  return (
    <SettingsModal open={open} onOpenChange={onOpenChange} tab={tab} onTabChange={setTab}>
      <ListSection
        legend="You"
        items={[
          {
            id: "name",
            title: "Name",
            actions: <Text className="font-sans text-sm text-muted-foreground">Alex Adams</Text>,
            onSelect: () => undefined,
          },
          {
            id: "email",
            title: "Email",
            description: "Signed in with Google",
            actions: <Text className="font-sans text-sm text-muted-foreground">alex@example.com</Text>,
          },
        ]}
      />
      <ListSection
        items={[
          {
            id: "logout",
            title: "Log out",
            actions: (
              <Button variant="outline" size="sm">
                Log out
              </Button>
            ),
          },
          {
            id: "delete",
            title: "Delete account",
            description: "Removes all Bots and data",
            actions: (
              <Button variant="destructive" size="sm">
                Delete
              </Button>
            ),
          },
        ]}
      />
    </SettingsModal>
  );
}

function ChatScreen() {
  const [settings, setSettings] = useState(false);
  const [panel, setPanel] = useState(false);
  const [view, setView] = useState<BotPanelView>("profile");
  const items: { id: string; node: ReactNode }[] = [
    { id: "u1", node: <ChatMessage sender="user" text="What does my week look like?" viewport="mobile" /> },
    {
      id: "b1",
      node: (
        <ChatTurn>
          <WorkedTrace state="done" steps={steps} elapsedMs={72_000} />
          <ChatMessage
            sender="bot"
            text="Busy Tuesday, light Friday. You have **9 meetings** and 2 deadlines."
            viewport="mobile"
          />
          <ChatMessageFooter type="bot-actions" />
        </ChatTurn>
      ),
    },
    {
      id: "u2",
      node: <ChatMessage sender="user" text="Move my 1:1s to Friday if people are free." viewport="mobile" />,
    },
    {
      id: "b2",
      node: (
        <ChatMessage
          sender="bot"
          text="Lina and Sam said yes. Dana asked to move Thursday too, so I drafted a reply for you."
          viewport="mobile"
        />
      ),
    },
    { id: "u3", node: <ChatMessage sender="user" text="Reply to Dana that Thursday at 2 works." viewport="mobile" /> },
  ];
  return (
    <AppShell
      sidebar={<Sidebar active="chats" onOpenSettings={() => setSettings(true)} />}
      topBar={
        <TopBar
          identity={{ name: "Chief of Staff", characters: ["chief-of-staff"], onSelect: () => setPanel(true) }}
          onMore={() => undefined}
        />
      }
      composer={
        <Composer
          placeholder="Message Chief of Staff"
          mentionItems={mentionItems}
          skillItems={skillItems}
          onMic={() => undefined}
          docked={
            <DockedApproval
              meta="Waiting for you · 1 of 2"
              title="Reply to Dana Lee"
              description="Send from your Gmail."
            />
          }
        />
      }
      rightPanel={
        panel ? (
          <BotPanel
            bot="Chief of Staff"
            character="chief-of-staff"
            status="Asks before making changes"
            view={view}
            onViewChange={setView}
            onClose={() => setPanel(false)}
          >
            <ListSection
              legend="Brain"
              items={[
                { id: "m", title: "Model", description: "Claude Sonnet 5.5", onSelect: () => undefined },
                { id: "a", title: "Apps", description: "Gmail, Google Calendar", onSelect: () => undefined },
              ]}
            />
          </BotPanel>
        ) : undefined
      }
    >
      <MessageList items={items} label="Chief of Staff" />
      <SettingsDemo open={settings} onOpenChange={setSettings} />
    </AppShell>
  );
}

function DeskScreen() {
  return (
    <AppShell sidebar={<Sidebar active="desk" />}>
      <PageContent>
        <PageHeader title="Desk" description="What your Bots finished and what needs you." />
        <FilterBar>
          <FilterSelect label="Bot" options={[{ value: "all", label: "All bots" }]} value="all" />
          <FilterSelect label="Type" options={[{ value: "all", label: "All types" }]} value="all" />
        </FilterBar>
        <GroupHeader label="Needs you" count={2} size="lg" />
        <DeskCard
          kind="proposal"
          bot="Chief of Staff"
          character="chief-of-staff"
          source="Inbox · Waiting since 09:12"
          title="Send reply to Dana Lee"
          body="I wrote a reply about the launch date. It goes out when you approve."
        />
        <DeskCard
          kind="needs-you"
          bot="Code Bot"
          character="code-bot"
          source="Nightly test check · Missed"
          title="Nightly test check didn’t run"
          body="Code Bot could not run the nightly test check. Your Desktop was offline."
        />
      </PageContent>
    </AppShell>
  );
}

function SidebarScreen() {
  return (
    // L1 is the shell's sidebar drawer: same insets as `AppShell` gives it.
    <SafeAreaView edges={["top", "bottom"]} className="flex-1 bg-sidebar">
      <Sidebar active="chats" />
    </SafeAreaView>
  );
}

function ThreadScreen() {
  return (
    // L7: the Thread Panel is the shell's right panel, covering the screen.
    <AppShell
      sidebar={<Sidebar active="chats" />}
      rightPanel={
        <ThreadPanel channel="#pricing-desk" onClose={() => undefined} composer={<Composer placeholder="Reply…" />}>
          <ChatMessage
            sender="bot"
            header={{ name: "Research Bot", character: "research-bot", meta: "09:12" }}
            text="Paddle dropped its Pro tier price by 10%."
            viewport="mobile"
          />
          <ChatMessage
            sender="bot"
            header={{ name: "Chief of Staff", character: "chief-of-staff", meta: "09:20" }}
            text="Noted for Monday's review."
            viewport="mobile"
          />
        </ThreadPanel>
      }
    >
      <View />
    </AppShell>
  );
}

function WelcomeScreen() {
  const [email, setEmail] = useState(false);
  return (
    <AuthLayout viewport="mobile">
      <WelcomeActions onGoogle={() => undefined} onGitHub={() => undefined} onEmail={() => setEmail(true)} />
      <Drawer open={email} onOpenChange={setEmail}>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>Sign in to Duck Bot</DrawerTitle>
          </DrawerHeader>
          <AuthEmailForm mode="sign-in" onSubmit={() => undefined} onSwitch={() => undefined} />
        </DrawerContent>
      </Drawer>
    </AuthLayout>
  );
}

function SettingsScreen() {
  const [open, setOpen] = useState(true);
  return (
    <View className="flex-1 items-center justify-center bg-background">
      <Button variant="outline" onPress={() => setOpen(true)}>
        Open Settings
      </Button>
      <SettingsDemo open={open} onOpenChange={setOpen} />
    </View>
  );
}

export const screenSections: GallerySection[] = [
  {
    id: "screen-chat",
    title: "Screen: Chat (L2/L10) — hamburger opens sidebar, pill opens Bot settings",
    bare: true,
    render: () => <ChatScreen />,
  },
  { id: "screen-chats", title: "Screen: Chats sidebar (L1)", bare: true, render: () => <SidebarScreen /> },
  { id: "screen-desk", title: "Screen: Desk (L4)", bare: true, render: () => <DeskScreen /> },
  { id: "screen-thread", title: "Screen: Channel thread (L7)", bare: true, render: () => <ThreadScreen /> },
  { id: "screen-settings", title: "Screen: Settings Sheet (M1/M2)", bare: true, render: () => <SettingsScreen /> },
  { id: "screen-welcome", title: "Screen: Welcome (K2/K4)", bare: true, render: () => <WelcomeScreen /> },
];
