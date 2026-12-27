import type { ReactNode } from "react";
import {
  AgendaRow,
  AppShell,
  AppSidebar,
  AuthCard,
  AuthLayout,
  BotMarkdown,
  ChatMessage,
  ChatMessageFooter,
  ChatTurn,
  Composer,
  ContactsPanel,
  DeskCard,
  FilterBar,
  FilterSelect,
  GroupHeader,
  MessageList,
  NowLine,
  PageContent,
  PageHeader,
  Rail,
  SurfaceOutput,
  TopBar,
  UsageRingButton,
  UserMenu,
  WeekStrip,
  WorkedTrace,
  type RailDestination,
} from "../src/index";
import { week } from "./data";

function Sidebar({ active }: { active: RailDestination }) {
  return (
    <AppSidebar
      rail={
        <Rail
          active={active}
          usage={<UsageRingButton ringLimits={[0.3, 0.7]} botLines={["Chief of Staff · 40 of 50 Runs today"]} />}
          user={<UserMenu name="Alex Adams" email="alex@example.com" initials="AA" />}
        />
      }
      panel={
        <ContactsPanel
          pinned={[
            { id: "1", label: "Chief of Staff", characters: ["chief-of-staff"], active: active === "chats" },
            { id: "2", label: "Launch team", characters: ["research-bot", "code-bot"] },
            { id: "3", label: "Code Bot", characters: ["code-bot"], badge: 1 },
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
                  id: "g",
                  kind: "group",
                  name: "Weekly review",
                  preview: "Chief of Staff: Summary is ready",
                  characters: ["chief-of-staff", "research-bot"],
                },
              ],
            },
            {
              label: "Channels",
              rows: [
                { id: "c1", kind: "channel", name: "pricing-desk", badge: 2, unread: true },
                { id: "c2", kind: "channel", name: "inbox-triage" },
              ],
            },
          ]}
        />
      }
    />
  );
}

const bots = [
  { value: "all", label: "All bots" },
  { value: "cos", label: "Chief of Staff", character: "chief-of-staff" as const },
];

function PageScreen({ active, children }: { active: RailDestination; children: ReactNode }) {
  return (
    <AppShell sidebar={<Sidebar active={active} />} topBar={<TopBar />}>
      <PageContent>{children}</PageContent>
    </AppShell>
  );
}

export const screens: Record<string, { title: string; figma: string; render: () => ReactNode }> = {
  b4: {
    title: "B4 Work done",
    figma: "screens/B4-work-done.png",
    render: () => (
      <AppShell
        sidebar={<Sidebar active="chats" />}
        topBar={<TopBar identity={{ name: "Chief of Staff", characters: ["chief-of-staff"] }} />}
        composer={<Composer placeholder="Message Chief of Staff" onMic={() => {}} onAttach={() => {}} />}
      >
        <MessageList
          label="Chief of Staff"
          startAt="start"
          items={[
            { id: "u1", node: <ChatMessage sender="user" text="Triage my inbox now." /> },
            {
              id: "b1",
              node: (
                <ChatTurn className="gap-3">
                  <WorkedTrace
                    className="mb-3"
                    state="done"
                    elapsedMs={42_000}
                    steps={[{ id: "1", label: "Checked Gmail", status: "done" }]}
                  />
                  <ChatMessage sender="bot">
                    <BotMarkdown>Inbox sorted. Three emails need you today.</BotMarkdown>
                  </ChatMessage>
                  <SurfaceOutput
                    metrics={[
                      { label: "Needs you", value: "3" },
                      { label: "Sorted", value: "18" },
                      { label: "Archived", value: "42" },
                    ]}
                    items={[
                      { id: "1", label: "Lina Park · Contract renewal", badge: "Reply today" },
                      { id: "2", label: "Figma · Invoice due Friday", badge: "Check" },
                      { id: "3", label: "Sam · Offsite dates", badge: "Pick a date" },
                    ]}
                    secondaryAction={{ label: "Watch every Monday" }}
                    primaryAction={{ label: "Draft a team summary" }}
                  />
                  <ChatMessageFooter type="bot-actions" />
                </ChatTurn>
              ),
            },
          ]}
        />
      </AppShell>
    ),
  },
  d1: {
    title: "D1 Desk · Needs you",
    figma: "screens/D1-desk-needs-you.png",
    render: () => (
      <PageScreen active="desk">
        <PageHeader title="Desk" description="What your Bots finished and what needs you." />
        <FilterBar>
          <FilterSelect label="Bot" options={bots} value="all" />
          <FilterSelect label="Type" options={[{ value: "all", label: "All types" }]} value="all" />
        </FilterBar>
        <div className="flex flex-col gap-3">
          <GroupHeader label="Needs you" count={2} size="lg" />
          <DeskCard
            kind="needs-you"
            secondaryAction={{ label: "Deny" }}
            primaryAction={{ label: "Approve" }}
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
        </div>
        <div className="flex flex-col gap-3">
          <GroupHeader label="Done while you were away" size="lg" />
          <DeskCard
            kind="done"
            bot="Research Bot"
            character="research-bot"
            source="Weekly digest · 09:00"
            title="Pricing brief ready"
            body="3 new sources since Monday. Two competitors changed their prices this morning."
          />
        </div>
      </PageScreen>
    ),
  },
  e3: {
    title: "E3 Routines",
    figma: "screens/E3-routines.png",
    render: () => (
      <PageScreen active="routines">
        <PageHeader title="Routines" description="Your Bots do these on a schedule." />
        <WeekStrip
          days={week}
          rangeLabel="7 – 13 Dec 2026"
          filter={<FilterSelect label="Bot" options={bots} value="all" />}
        />
        <div className="flex flex-col gap-3">
          <GroupHeader label="Today" meta="Tue 8 Dec" />
          <AgendaRow
            time="08:00"
            title="Morning brief"
            bot="Chief of Staff"
            character="chief-of-staff"
            detail="Every weekday · Done 08:02"
            state="done"
          />
          <NowLine label="Now 10:30" />
          <AgendaRow
            time="14:00"
            title="Repo watcher"
            bot="Code Bot"
            character="code-bot"
            detail="Every day · Only wakes on changes"
          />
        </div>
        <div className="flex flex-col gap-3">
          <GroupHeader label="Tomorrow" meta="Wed 9 Dec" />
          <AgendaRow
            time="08:00"
            title="Morning brief"
            bot="Chief of Staff"
            character="chief-of-staff"
            detail="Every weekday"
          />
          <AgendaRow
            time="14:00"
            title="Repo watcher"
            bot="Code Bot"
            character="code-bot"
            detail="Every day · Only wakes on changes"
          />
        </div>
      </PageScreen>
    ),
  },
  k1: {
    title: "K1 Sign in",
    figma: "screens/K1-sign-in.png",
    render: () => (
      <AuthLayout>
        <AuthCard mode="sign-in" onGoogle={() => {}} onGitHub={() => {}} onSubmit={() => {}} onSwitch={() => {}} />
      </AuthLayout>
    ),
  },
};
