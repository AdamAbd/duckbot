import { SandboxAccount, SandboxFolder, type DesktopView, type ComputerView } from "./coding";
import { z } from "zod";
import { Skill } from "./capabilities";
import { BrainOverrides, interactiveBrain, type ModelSlots } from "./brain";
import { Id, Slug, Timestamp } from "./ids";
import { DreamingSettings } from "./memory";
import { Policy } from "./policy";
import { HeartbeatSettings, RunLimit, ExecutionTarget } from "./proactivity";
import { BotCharacter, BotTint } from "./team";

export const CHIEF_OF_STAFF_SLUG = "chief-of-staff";
export const CHIEF_OF_STAFF_NAME = "Chief of Staff";

export const BotRole = z.enum(["chief-of-staff", "specialist"]);
export type BotRole = z.infer<typeof BotRole>;

/** Directory row (D1 `bots`). Per-Bot state lives in the `BotAgent` DO. */
export const Bot = z.object({
  id: Id,
  slug: Slug,
  name: z.string().min(1).max(80),
  role: BotRole,
  isCopy: z.boolean().optional(),
  isShared: z.boolean().optional(),
  makerName: z.string().optional(),
  readyId: z.uuid().optional(),
  description: z.string().max(500).default(""),
  status: z.enum(["active", "paused"]).default("active"),
  /** M5: `duckvatar` character (one of the three exported ducks). */
  character: BotCharacter.default("chief-of-staff"),
  /** Saved Bot Tint for Groups and Channels. Direct chat never shows it. */
  tint: BotTint.optional(),
  /** Newest message on one line (`You: ` for a User message), for Surfaces that do not read `GET /api/conversations`. */
  lastReplyPreview: z.string().max(200).nullable().optional(),
  createdAt: Timestamp,
});
export type Bot = z.infer<typeof Bot>;

export const SharedSkill = Skill.pick({ name: true, slug: true, repo: true, path: true, commitSha: true }).extend({
  source: z.enum(["github", "skills.sh"]),
});
export type SharedSkill = z.infer<typeof SharedSkill>;

/** Per-Bot settings (Bot Panel). Stored in the `BotAgent` DO. */
export const BotSettings = z.object({
  brain: BrainOverrides.default({}),
  copy: z
    .object({
      apps: z.array(z.string()),
      skills: z.array(SharedSkill),
      approvedSkills: z.array(SharedSkill).optional(),
    })
    .optional(),
  policy: Policy,
  heartbeat: HeartbeatSettings,
  runLimit: RunLimit,
  /** Nightly Dreaming (03:00 local by default). */
  dreaming: DreamingSettings.default({ enabled: true, time: "03:00" }),
  execution: ExecutionTarget.default("cloud"),
  /** Read-only list of Desktop folders allowed in the Desktop app. */
  desktopId: z.string().nullable().optional(),
  sandboxAccount: SandboxAccount.optional(),
  sandboxFolderIds: z.record(SandboxAccount, z.string()).optional(),
  sandboxFolders: z.record(SandboxAccount, SandboxFolder).optional(),
  projectTask: z.string().optional(),
  projectFolders: z.record(z.string(), z.string()).optional(),
  workingFolder: z.string().nullable().default(null),
  /** Bot Panel `Apps` / `Skills` toggles: everything is on unless listed here. */
  disabledApps: z.array(z.string()).default([]),
  disabledSkills: z.array(z.string()).default([]),
  disabledMcpServers: z.array(z.string()).default([]),
  /**
   * App Accounts by ID, and an MCP server by ID when a copied Bot can use it. `app:<app>`: the next MCP server of this App
   * stays off, and only the server writes it. Without a value, the first account of an App is on and each other one is
   * off (`isAccountOn`).
   */
  appAccountChoices: z.record(z.string(), z.boolean()).default({}),
  /** M5: Bot Panel `Profile` → `Instructions`, trusted only on a Bot the User made. */
  instructions: z.string().max(4000).default(""),
  /** M5: `Pause this Bot`. A paused Bot starts no turn and no Run until the User turns it on. */
  paused: z.boolean().default(false),
});
export type BotSettings = z.infer<typeof BotSettings>;

type SkillPin = Pick<Skill, "slug" | "source" | "repo" | "path" | "commitSha">;

export function sameSkillPin(a: SkillPin, b: SkillPin): boolean {
  return (
    a.slug === b.slug && a.source === b.source && a.repo === b.repo && a.path === b.path && a.commitSha === b.commitSha
  );
}

/** A copy must keep the reviewed source and version after installation. */
export function matchesSkillReview(settings: BotSettings, skill: SkillPin): boolean {
  if (settings.copy?.skills.some((item) => item.slug === skill.slug)) return false;
  const approved = settings.copy?.approvedSkills?.find((item) => item.slug === skill.slug);
  return !approved || sameSkillPin(approved, skill);
}

export function allowsSkillVersion(settings: BotSettings, skill: SkillPin & Pick<Skill, "stopReason">): boolean {
  return !skill.stopReason && !settings.disabledSkills.includes(skill.slug) && matchesSkillReview(settings, skill);
}

export function defaultDesktopId(desktops: Pick<DesktopView, "id" | "presence">[]) {
  return (desktops.find((d) => d.presence === "online") ?? desktops[0])?.id;
}

/** Computers and the server must agree on each Bot that needs another Main model before removal. */
export function computerAssignment(
  settings: BotSettings,
  slots: ModelSlots | undefined,
  source: DesktopView | ComputerView,
  desktops: DesktopView[],
) {
  const desktop = "presence" in source;
  const id = desktop ? source.id : source.computer?.id;
  const runsHere = desktop
    ? settings.execution === "desktop" && (settings.desktopId ?? defaultDesktopId(desktops)) === id
    : settings.execution === "computer" && (settings.sandboxAccount ?? "PRIMARY") === (source.account ?? "PRIMARY");
  const choice = slots && interactiveBrain(slots, settings.brain);
  const agent = (choice?.agentComputer ? choice.agentComputer === id : runsHere) ? choice?.agent : undefined;
  return { runsHere, agent };
}

/** One computer of the User that can run a Coding Agent. `account`: the Instabox account of a cloud Computer. */
export type AgentPlace = { id: string; kind: "desktop" } | { id: string; kind: "computer"; account: string };

/**
 * The settings of a Bot for a Coding Agent on the computer of its Model Slot. A project folder belongs to one
 * computer, so a different Desktop gets the folder that the User saved for it, or the private Bot folder (`null`).
 */
export function settingsOnComputer<
  T extends Pick<BotSettings, "execution" | "desktopId" | "sandboxAccount" | "workingFolder" | "projectFolders">,
>(settings: T, place: AgentPlace): T {
  if (place.kind === "computer")
    return { ...settings, execution: "computer", desktopId: null, sandboxAccount: place.account, workingFolder: null };
  const workingFolder =
    settings.desktopId === place.id ? settings.workingFolder : (settings.projectFolders?.[place.id] ?? null);
  return { ...settings, execution: "desktop", desktopId: place.id, workingFolder };
}

/** Partial update from the Bot Panel. Policy changes go through `UpdatePolicyInput`. */
export const UpdateBotSettingsInput = z.object({
  heartbeat: HeartbeatSettings.optional(),
  runLimit: RunLimit.optional(),
  dreaming: DreamingSettings.optional(),
  execution: ExecutionTarget.optional(),
  /** M3: Desktop working folder (must be in the Desktop allowlist; checked again at Run start). */
  desktopId: z.string().nullable().optional(),
  sandboxAccount: SandboxAccount.optional(),
  sandboxFolder: SandboxFolder.nullable().optional(),
  /** Change the folder on one Computer without changing `Runs on`. */
  computerFolder: z
    .object({ account: SandboxAccount, folderId: z.string().min(1).max(200), folder: SandboxFolder })
    .optional(),
  workingFolder: z.string().min(1).max(1024).nullable().optional(),
  /** The folder for a Coding Agent on the Desktop of its Model Slot. Null: private. It does not change `Runs on`. */
  projectFolder: z
    .object({ desktopId: z.string().min(1).max(100), folder: z.string().min(1).max(1024).nullable() })
    .optional(),
  disabledApps: z.array(z.string()).max(200).optional(),
  disabledSkills: z.array(z.string()).max(200).optional(),
  disabledMcpServers: z.array(z.string()).max(200).optional(),
  /** Only the accounts in it change. The pattern refuses the keys that only the server writes, for example `NO_ACCOUNTS`. */
  appAccountChoices: z.record(z.string().regex(/^[a-z][\w-]{0,63}$/i), z.boolean()).optional(),
  /** M5: Bot Panel `Profile` → `Instructions`. */
  instructions: z.string().trim().max(4000).optional(),
});
export type UpdateBotSettingsInput = z.infer<typeof UpdateBotSettingsInput>;

/** Answer of Delete Bot. `deleting`: a step failed and the server tries it again without the User. */
export const BotDeletion = z.object({ status: z.enum(["deleting", "deleted"]) });
export type BotDeletion = z.infer<typeof BotDeletion>;

export const CreateBotInput = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(500).optional(),
});
export type CreateBotInput = z.infer<typeof CreateBotInput>;

/**
 * Durable Object name for a Bot. Built only from IDs the server resolved from the
 * authenticated session, never from URL parameters (AGENTS.md "DO Safety").
 */
export function botAgentName(userId: string, botId: string): string {
  return `${userId}:${botId}`;
}

export function parseBotAgentName(name: string): { userId: string; botId: string } | null {
  const i = name.indexOf(":");
  if (i <= 0 || i === name.length - 1) return null;
  return { userId: name.slice(0, i), botId: name.slice(i + 1) };
}

/** Durable Object name for a User's `UserHub`. */
export function userHubName(userId: string): string {
  return userId;
}
