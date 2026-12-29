/**
 * The 21 feature groups of docs/roadmap/phase-3-ui.md, with the Figma page numbers, and the screens
 * that the command saves for each group. A group with `missing` has no screen in the application.
 * When a ticket adds a screen to a group, add its id here and take it in the matching `*.screens.ts`.
 */
export const THEMES = ["light", "dark"] as const;
export const SIZES = { 390: 844, 1440: 900 } as const;
export type Theme = (typeof THEMES)[number];
export type Width = keyof typeof SIZES;
export const WIDTHS: readonly Width[] = [390, 1440];

export interface FeatureGroup {
  id: string;
  name: string;
  screens: readonly string[];
  /** Why the group has no pictures. */
  missing?: string;
}

export const GROUPS = [
  { id: "01-account-access", name: "Account access", screens: ["sign-in", "sign-up", "sign-in-error"] },
  {
    id: "02-chat-and-replies",
    name: "Chat and replies",
    screens: [
      "first-model-key",
      "conversation",
      "steps-open",
      "message-actions",
      "message-menu",
      "selected-text",
      "reply-quote",
      "sent-quote",
      "reactions",
      "all-emojis",
      "all-emojis-touch",
      "sidebar-open",
      "failed-step",
      "question",
      "mention-menu",
      "working",
      "work-idle",
      "work-panel",
      "working-send-waits",
      "draft-files",
      "send-waits",
      "sent-files",
      "file-name-menu",
      "file-name-removed",
      "sent-file-names",
      "files-reaction",
      "file-preview",
      "file-drop",
      "file-refused",
      "incoming-email",
      "incoming-email-text",
      "report",
      "report-turn-off-link",
      "report-link-off",
    ],
  },
  { id: "03-approvals-and-secrets", name: "Approvals and Secrets", screens: ["approval", "denied", "secret-request"] },
  {
    id: "04-desk-and-memory",
    name: "Desk and Memory",
    screens: ["desk", "desk-empty", "memory", "long-term-memory", "memory-changes"],
  },
  {
    id: "05-routines",
    name: "Routines",
    screens: ["agenda-empty", "agenda", "routine-details", "trigger-approval", "trigger-not-connected"],
  },
  {
    id: "06-computers-and-coding-agents",
    name: "Computers and Coding Agents",
    screens: ["computers-empty", "computers", "computers-problems", "pair-desktop", "coding-run"],
  },
  {
    id: "07-groups-and-channels",
    name: "Groups and Channels",
    screens: [
      "new-menu",
      "new-group",
      "new-channel",
      "group",
      "group-menu",
      "who-replies",
      "group-archived",
      "channel",
      "thread",
      "handoff",
    ],
  },
  {
    id: "08-tasks",
    name: "Tasks",
    screens: ["empty", "list", "board", "filter", "no-match", "task-details", "removed", "new-task"],
  },
  {
    id: "09-account-settings",
    name: "Account settings",
    screens: [
      "settings-list",
      "account",
      "name-and-picture",
      "sign-in-methods",
      "devices",
      "agents-with-access",
      "general",
      "agent-consent",
    ],
  },
  {
    id: "10-models-and-providers",
    name: "Models and providers",
    screens: ["models", "model-picker", "advanced-models", "provider", "add-provider"],
  },
  {
    id: "11-apps-and-vault",
    name: "Apps and Vault",
    screens: [
      "apps",
      "connected-apps",
      "app-details",
      "app-accounts",
      "app-not-connected",
      "app-search",
      "add-mcp",
      "review-mcp-tools",
      "vault",
    ],
  },
  {
    id: "12-bot-settings",
    name: "Bot settings",
    screens: ["new-bot", "profile", "models", "policy-simple", "policy-advanced", "runs", "bot-app-accounts"],
  },
  { id: "13-notifications", name: "Notifications", screens: ["notifications"] },
  { id: "14-page-recovery", name: "Page recovery", screens: ["not-found", "server-error"] },
  {
    id: "15-admin",
    name: "Admin",
    screens: [],
    missing: "The code has no owner account, no /admin route, and no Admin page. M48 adds the group.",
  },
  {
    id: "16-view-and-control",
    name: "View and control",
    screens: [],
    missing: "The code cannot show or control the screen of a Computer or a Desktop. M15 adds the group.",
  },
  { id: "17-email-for-bots", name: "Email for Bots", screens: ["email-approval", "email-settings"] },
  { id: "18-usage", name: "Usage", screens: ["usage"] },
  {
    id: "19-skills",
    name: "Skills",
    screens: ["skills-empty", "installed", "skill-details", "add-skill", "skill-review"],
  },
  {
    id: "20-bots-and-sharing",
    name: "Bots and sharing",
    screens: [],
    missing: "Settings has no Bots tab, and a User cannot share a Bot. M28 and M46 add the group.",
  },
  {
    id: "21-images-and-voice",
    name: "Images and voice",
    screens: [],
    missing: "A Bot cannot make pictures, and the Composer has no voice. M37 and M44 add the group.",
  },
] as const satisfies readonly FeatureGroup[];

export type GroupId = (typeof GROUPS)[number]["id"];
export type ScreenOf<G extends GroupId> = Extract<(typeof GROUPS)[number], { id: G }>["screens"][number];

/** Screens that exist only in a narrow window. */
const NARROW_ONLY: ReadonlySet<string> = new Set([
  "02-chat-and-replies/sidebar-open",
  "09-account-settings/settings-list",
]);

export function widthsOf(group: string, screen: string): readonly Width[] {
  return NARROW_ONLY.has(`${group}/${screen}`) ? [390] : WIDTHS;
}

/** Every file that one group must have, relative to the output folder. */
export function filesOf(group: FeatureGroup): string[] {
  return group.screens.flatMap((screen) =>
    widthsOf(group.id, screen).flatMap((width) => THEMES.map((theme) => `${group.id}/${screen}.${width}.${theme}.png`)),
  );
}
