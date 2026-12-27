import type { BotTurnData, PickerItem, SidebarItem, WorkStep } from "../src/index";

export const steps: WorkStep[] = [
  {
    id: "s1",
    label: "Checked Gmail",
    status: "done",
    thinkingBefore: "Start with unread mail from today.",
    input: '{ "q": "is:unread newer_than:1d" }',
    output: "3 threads",
  },
  { id: "s2", label: "Read the thread with Dana", status: "done" },
  { id: "s3", label: "Checked your calendar", status: "done" },
  { id: "s4", label: "Drafted a reply", status: "done" },
];

export const failedSteps: WorkStep[] = [
  { id: "f1", label: "Checked Gmail", status: "done" },
  { id: "f2", label: "Couldn't reach Notion", status: "error" },
  { id: "f3", label: "Drafted a reply", status: "done" },
];

export const mentionItems: PickerItem[] = [
  { id: "cos", label: "Chief of Staff", group: "Bots", character: "chief-of-staff" },
  { id: "research", label: "Research Bot", group: "Bots", character: "research-bot" },
  { id: "code", label: "Code Bot", group: "Bots", character: "code-bot" },
  { id: "gmail", label: "Gmail", group: "Apps", logo: "gmail" },
  { id: "github", label: "GitHub", group: "Apps", logo: "github" },
];

export const skillItems: PickerItem[] = [
  { id: "brief", label: "Morning brief", description: "Meetings and mail that need you", group: "Skills" },
  { id: "triage", label: "Inbox triage", description: "Sort, label and draft replies", group: "Skills" },
];

export const turn: BotTurnData = {
  id: "t1",
  trace: { state: "done", steps, elapsedMs: 72_000 },
  messages: [
    {
      id: "m1",
      sender: "bot",
      text: "Dana asked to move the design review. **Thursday 14:00** works for both of you.\n\n- Stand-up at 09:30\n- Design review at 13:00\n- Call with Dana at 16:00",
    },
  ],
};

export const week = [
  { date: "2026-12-07", weekday: "Mon", day: "7" },
  { date: "2026-12-08", weekday: "Tue", day: "8", today: true, hasRoutines: true },
  { date: "2026-12-09", weekday: "Wed", day: "9", hasRoutines: true },
  { date: "2026-12-10", weekday: "Thu", day: "10", hasRoutines: true },
  { date: "2026-12-11", weekday: "Fri", day: "11", hasRoutines: true },
  { date: "2026-12-12", weekday: "Sat", day: "12" },
  { date: "2026-12-13", weekday: "Sun", day: "13" },
];

export const sidebarPinned: SidebarItem = {
  id: "chief-of-staff",
  kind: "bot",
  name: "Chief of Staff",
  preview: "Needs your Approval",
  status: "approval",
  time: "09:41",
  characters: ["chief-of-staff"],
};

export const sidebarRecent: SidebarItem[] = [
  {
    id: "r",
    kind: "bot",
    name: "Research Bot",
    preview: "3 new sources on pricing",
    time: "09:12",
    unread: 2,
    characters: ["research-bot"],
  },
  {
    id: "c",
    kind: "bot",
    name: "Code Bot",
    preview: "Couldn't finish",
    status: "failed",
    time: "Mon",
    characters: ["code-bot"],
  },
  {
    id: "g",
    kind: "group",
    name: "Weekly review",
    preview: "Summary is ready",
    time: "Sun",
    characters: ["chief-of-staff", "research-bot"],
  },
  { id: "c1", kind: "channel", name: "pricing-desk", preview: "New renewal terms", time: "8 Dec", unread: 120 },
  { id: "c2", kind: "channel", name: "inbox-triage" },
];
