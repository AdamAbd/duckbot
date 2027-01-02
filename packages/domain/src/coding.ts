import { z } from "zod";
import { AgentLogin, AllowedFolder, FolderRequest, BridgeAuth, DetectedAgent, SessionEventType } from "./bridge";
import { ComputerCapabilities, DesktopPlatform, DEFAULT_COMPUTER_AUTO_PAUSE_MINUTES } from "./capabilities";
import { Id, Timestamp } from "./ids";
import { CodingAgent, type AuthMode } from "./vendor-policy";

/**
 * A Coding Agent handles direct chat or a delegated task (ADR 0012).
 * Each Run records the agent, auth source, execution target, worktree and branch.
 */

export const CodingExecutor = z.enum(["desktop", "computer"]);
export type CodingExecutor = z.infer<typeof CodingExecutor>;

/**
 * How the Coding Agent authenticated. `api_key`: BYOK key from Vault (Desktop: per-Run env).
 * `local_login`: the vendor's own sign-in on the Desktop (never read by Duck Bot).
 * `instabox_secret`: an Instabox org Secret placeholder on the Computer (proxy swaps the value).
 * `agent_vault`: an Infisical Agent Vault proxy session (placeholders only).
 */
export const CodingAuthSource = z.enum(["api_key", "local_login", "instabox_secret", "agent_vault"]);
export type CodingAuthSource = z.infer<typeof CodingAuthSource>;

export const CodingRunStatus = z.enum([
  "starting",
  "running",
  "waiting",
  "succeeded",
  "failed",
  "cancelled",
  "timed_out",
]);
export type CodingRunStatus = z.infer<typeof CodingRunStatus>;

export const CODING_RUN_ACTIVE: ReadonlyArray<CodingRunStatus> = ["starting", "running", "waiting"];
export function isCodingRunActive(status: CodingRunStatus): boolean {
  return CODING_RUN_ACTIVE.includes(status);
}

export const CodingRunKind = z.enum(["coding-agent", "terminal", "skill-script"]);
export type CodingRunKind = z.infer<typeof CodingRunKind>;

export const CodingRun = z.object({
  id: Id,
  botId: Id,
  kind: CodingRunKind,
  /** Null for `terminal` and `skill-script`. */
  agent: CodingAgent.nullable(),
  executor: CodingExecutor,
  desktopId: z.string().nullable(),
  computerId: z.string().nullable(),
  /** The tool call that started the Run. */
  toolCallId: z.string().nullable().default(null),
  /** Name of the Desktop or Computer when the Run started. A later rename or removal does not change it. */
  computerName: z.string().nullable().default(null),
  /** Folder of the Run: a full path, or `PRIVATE_FOLDER`. Null: not known (a Run before M22). */
  folder: z.string().nullable().default(null),
  authSource: CodingAuthSource.nullable(),
  mode: z.enum(["interactive", "scheduled"]),
  /** The work turn that delegated this Run, and its chat thread. */
  turnRunId: z.string().nullable(),
  threadId: z.string().nullable(),
  routineId: z.string().nullable(),
  /** Display title (first line of the task). Never a Secret value. */
  title: z.string().max(200),
  projectDir: z.string().nullable(),
  worktree: z.string().nullable(),
  branch: z.string().nullable(),
  commit: z.string().nullable(),
  pullRequestUrl: z.string().nullable(),
  summary: z.string().nullable(),
  status: CodingRunStatus,
  exitCode: z.number().int().nullable(),
  /** Deterministic error code when the Run did not start or failed (bridge error codes). */
  errorCode: z.string().nullable(),
  budgetSeconds: z.number().int(),
  startedAt: Timestamp,
  endedAt: Timestamp.nullable(),
});
export type CodingRun = z.infer<typeof CodingRun>;

const OutputGaps = z.array(z.object({ from: z.number().int().positive(), to: z.number().int().positive() }));

export const CodingOutputChunk = z.object({
  gapsBefore: OutputGaps.optional(),
  runId: Id,
  seq: z.number().int().min(1),
  type: SessionEventType,
  /** Redacted of Secret values. */
  text: z.string().nullable(),
  tool: z.string().nullable(),
  at: Timestamp,
});
export type CodingOutputChunk = z.infer<typeof CodingOutputChunk>;

export const CodingRunDetail = z.object({
  run: CodingRun,
  output: z.array(CodingOutputChunk),
  pendingGaps: OutputGaps.optional(),
  removedRows: z.number().int().nonnegative().optional(),
});
export type CodingRunDetail = z.infer<typeof CodingRunDetail>;

/** Folder value for the private folder of a Bot. It is not a project, and it has no branch. */
export const PRIVATE_FOLDER = "@bot";

/** `@bot/<id>/sub` (the Bridge reference) -> `@bot/sub`. Other folders do not change. */
export function placeFolder(folder: string): string {
  return folder.replace(/^@bot\/[^/]*/, PRIVATE_FOLDER);
}

/**
 * Where a Coding Agent works, for its Approval card. Only the server and the Desktop write it, never
 * a Model. Null: not known. `account` is a fixed list, so it cannot hold a token or a Secret value.
 */
export const CodingPlace = z.object({
  agent: CodingAgent.nullable(),
  computer: z.string().nullable(),
  /** Folder of the Run. */
  folder: z.string().nullable(),
  /** Folder of the action, when the Desktop knows that it is not the Run folder. */
  actionFolder: z.string().nullable().default(null),
  branch: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("name"), name: z.string() }),
      /** The Run makes its branch when it starts. */
      z.object({ kind: z.literal("new") }),
      z.object({ kind: z.literal("none") }),
    ])
    .nullable(),
  account: CodingAuthSource.nullable(),
});
export type CodingPlace = z.infer<typeof CodingPlace>;

const UNKNOWN_PLACE: CodingPlace = {
  agent: null,
  computer: null,
  folder: null,
  actionFolder: null,
  branch: null,
  account: null,
};

/** What the Approval card of a Coding Agent shows. */
export interface CodingApproval {
  /** `task`: start a Run. `command`: one shell command. `request`: another action of the agent. */
  kind: "task" | "command" | "request";
  /** Full text, or the part that is known. */
  text: string | null;
  /** The other values of the tool call, for example the new text of a file. */
  values: Record<string, unknown>;
  /** False: a part of the text, or a value, can be missing. */
  complete: boolean;
  place: CodingPlace;
}

/** Null when the Approval is not for a Coding Agent. A value that is missing or not valid is null. */
export function codingApproval(a: { toolName: string; input: unknown }): CodingApproval | null {
  if (a.toolName !== "coding_agent") return null;
  const input = (a.input && typeof a.input === "object" ? a.input : {}) as Record<string, unknown>;
  const place = CodingPlace.safeParse(input.place);
  const task = typeof input.task === "string";
  const text = task ? input.task : input.detail;
  return {
    kind: task ? "task" : input.tool === "Bash" || input.tool === "command" ? "command" : "request",
    text: typeof text === "string" && text ? text : null,
    values: input.values && typeof input.values === "object" ? { ...input.values } : {},
    complete: task || input.complete === true,
    place: place.success ? place.data : UNKNOWN_PLACE,
  };
}

/** Longest task text of one Run. It holds a text file of `MAX_CHAT_FILE_CHARS`. */
export const MAX_CODING_TASK_CHARS = 64_000;

/** Longest task in bytes: the limit of the Desktop app, and of one shell argument on a Computer (128 KB). */
const MAX_CODING_TASK_BYTES: Record<CodingExecutor, number> = { desktop: 100_000, computer: 120_000 };

/** Does this task fit one Run? If not, the User must send less text. */
export function codingTaskFits(task: string, executor: CodingExecutor): boolean {
  if (task.length > MAX_CODING_TASK_CHARS) return false;
  // `ComputerExecutor` quotes the task three times: one quote becomes 40 characters.
  const sent = executor === "computer" ? task.replaceAll("'", "'".repeat(40)) : task;
  return new TextEncoder().encode(sent).length <= MAX_CODING_TASK_BYTES[executor];
}

/** Default and maximum time for one Coding Agent Run (Bot Panel `Coding Agent time limit`). */
export const DEFAULT_CODING_RUN_SECONDS = 30 * 60;
export const MAX_CODING_RUN_SECONDS = 4 * 3600;
/** Kill switch target: an active Run stops within this time. */
export const KILL_SWITCH_TARGET_MS = 5_000;

/** Branch for one Run. Output is always a branch or a pull request, never the default branch. */
export function codingRunBranch(runId: string): string {
  return `duckbot/${runId}`;
}

/** Map a Bridge auth value to the vendor policy auth mode (ADR 0005). */
export function authModeFor(source: CodingAuthSource): AuthMode {
  return source === "local_login" ? "local-login" : "byok-api-key";
}

/** Default auth for a Coding Agent (bridge.md): BYOK for Claude Code and Codex, local login for `agy`. */
export function defaultCodingAuth(agent: CodingAgent): z.infer<typeof BridgeAuth> {
  return agent === "agy" ? "local_login" : "api_key";
}

/**
 * True when a shell command clearly deletes data, so it always asks the User. This is a word check,
 * not a parser: it can ask too often, and a hidden delete can pass. The vendor sandbox is the limit
 * for what a command can reach.
 */
export function deletesData(command: string): boolean {
  // `r\m`, `r''m`, and `"rm"` are all `rm` for a shell.
  const c = command.replace(/\\\r?\n/g, " ").replace(/[\\'"]/g, "");
  return DELETE_COMMANDS.some((re) => re.test(c));
}

const DELETE_COMMANDS = [
  /(^|[^\w.-])(rm|rmdir|unlink|shred|truncate|srm|trash|del|erase|rd|mkfs(\.\w+)?|dd)(?=$|[\s;&|)`])/i,
  /(^|[^a-z])(delete|destroy|purge|prune|drop\s+(table|database|schema|index|view|column)|Remove-Item)(?![a-z])/i,
  /\b(rmtree|rmSync|rmdirSync|unlinkSync|rimraf|removedirs)\b|\b(os|fs|fsp|File|FileUtils|shutil)\.(promises\.)?(remove|rm|rmdir|unlink|rm_rf?)\b/,
  /\btruncate\s+table\b/i,
  /\bgit\b[^\n;|&]*\s(clean|reset\s[^\n;|&]*--hard|checkout\s+(--|\.)|restore|branch\s[^\n;|&]*-\w*[dD]|stash\s+(drop|clear)|push\s[^\n;|&]*(--force|--mirror|-\w*[fd]\b|\s[+:]\S)|worktree\s+remove|tag\s+-d)/,
  /\brsync\b[^\n;|&]*--del/,
];

/** Vault Secret name of the BYOK key for a Coding Agent, and the host it is bound to. */
export const CODING_AGENT_KEYS: Record<CodingAgent, { secretName: string; env: string; host: string } | null> = {
  "claude-code": { secretName: "ANTHROPIC_API_KEY", env: "ANTHROPIC_API_KEY", host: "api.anthropic.com" },
  codex: { secretName: "OPENAI_API_KEY", env: "OPENAI_API_KEY", host: "api.openai.com" },
  agy: null,
  opencode: { secretName: "ANTHROPIC_API_KEY", env: "ANTHROPIC_API_KEY", host: "api.anthropic.com" },
};

// ---------------------------------------------------------------------------------------------
// Desktop (paired machine) and Computer (Instabox) views
// ---------------------------------------------------------------------------------------------

export const DesktopPresence = z.enum(["online", "asleep", "offline"]);
export type DesktopPresence = z.infer<typeof DesktopPresence>;

/**
 * The color of a Desktop or a Computer, in the order of the choice. The server gives a new computer a color that no
 * other computer of the User has. When all are in use, it gives the one with the fewest computers, and the first one
 * at equal use. The color is never the only sign: always show the name too.
 */
export const ComputerColor = z.enum(["violet", "cyan", "orange", "green", "pink", "yellow", "blue", "gray"]);
export type ComputerColor = z.infer<typeof ComputerColor>;
/** Absent: an older server, or a color of a newer one. */
const computerColor = ComputerColor.optional().catch(undefined);

export const ComputerName = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\p{Cc}]+$/u);
export const EditComputer = z.object({
  id: Id,
  kind: z.enum(["desktop", "computer"]),
  name: ComputerName,
  color: ComputerColor,
});
export type EditComputer = z.infer<typeof EditComputer>;

export const DesktopFolderAction = z.discriminatedUnion("action", [
  z
    .object({ action: z.literal("remove"), path: AllowedFolder.shape.path, updatedAt: z.number().int().nonnegative() })
    .strict(),
  z
    .object({ action: z.literal("request"), path: FolderRequest.shape.path, surface: FolderRequest.shape.surface })
    .strict(),
  z.object({ action: z.literal("cancel"), id: z.uuid() }).strict(),
]);
export type DesktopFolderAction = z.infer<typeof DesktopFolderAction>;
export const DesktopView = z.object({
  id: Id,
  name: z.string(),
  color: computerColor,
  platform: DesktopPlatform,
  capabilities: ComputerCapabilities.optional(),
  protocol: z.union([z.literal(1), z.literal(2)]).optional(),
  appVersion: z.string().nullable(),
  presence: DesktopPresence,
  pairedAt: Timestamp,
  lastSeenAt: Timestamp.nullable(),
  canRequestFolder: z.boolean().optional(),
  folderRequest: FolderRequest.extend({ expired: z.boolean(), failed: z.boolean() }).optional(),
  canRemoveFolder: z.boolean().optional(),
  folders: z.array(AllowedFolder),
  defaultFolder: z.string().optional(),
  foldersUpdatedAt: Timestamp.nullable(),
  availableAgents: z.array(CodingAgent).optional(),
  disabledAgents: z.array(CodingAgent).optional(),
  agents: z.array(DetectedAgent),
  agentsCheckedAt: Timestamp.nullable(),
  activeRuns: z.number().int().min(0),
});
export type DesktopView = z.infer<typeof DesktopView>;

export const ComputerStatus = z.enum(["none", "creating", "running", "paused", "error"]);
export type ComputerStatus = z.infer<typeof ComputerStatus>;

export const SandboxAccount = z.string().regex(/^[A-Z0-9_]{1,32}$/);
export const SandboxFolder = z
  .string()
  .max(200)
  .regex(/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*(?:\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)*$/)
  .refine((v) => v.split("/")[0] !== "runs");
export function instaboxSecret(account = "PRIMARY") {
  return account === "PRIMARY" ? "INSTABOX_API_KEY" : "INSTABOX_API_KEY_" + SandboxAccount.parse(account);
}
export const ComputerFolders = z.array(z.object({ id: z.string(), path: SandboxFolder }));
export type ComputerFolders = z.infer<typeof ComputerFolders>;

/** A folder keeps its identity when its path changes. The first folder is the default. */
export function selectedComputerFolder(folders: ComputerFolders, legacy?: string, id?: string) {
  return folders.find((f) => f.id === (id ?? legacy)) ?? folders[0];
}

export function computerRunPath(botId: string, folder: string | null) {
  const prefix = `~/duckbot/${botId.replace(/[^\w-]/g, "")}/`;
  if (!folder?.startsWith(prefix)) return null;
  // Older Runs can include a relative project path such as "./app".
  return folder
    .slice(prefix.length)
    .split("/")
    .filter((part) => part && part !== ".")
    .join("/");
}

export const ComputerView = z.object({
  capabilities: ComputerCapabilities.optional(),
  account: SandboxAccount.optional(),
  folder: SandboxFolder.optional(),
  folders: ComputerFolders.optional(),
  folderRevision: z.number().int().min(0).optional(),
  legacyBotFolders: z.boolean().optional(),
  /** True when the Instabox API key is in Vault. */
  hasKey: z.boolean(),
  status: ComputerStatus,
  /** Why the last check failed. `key_rejected`: Instabox did not accept the key. */
  problem: z.enum(["unreachable", "key_rejected"]).optional(),
  computer: z
    .object({
      id: Id,
      name: z.string(),
      color: computerColor,
      autoPauseMinutes: z.number().int(),
      createdAt: Timestamp,
    })
    .nullable(),
  /** Coding Agents found on the Computer (`agents.detect` equivalent). */
  availableAgents: z.array(CodingAgent).optional(),
  disabledAgents: z.array(CodingAgent).optional(),
  agents: z.array(DetectedAgent).default([]),
  checkedAt: Timestamp.nullable(),
});
export type ComputerView = z.infer<typeof ComputerView>;

export const ComputersView = z.object({
  cliReleased: z.boolean().optional(),
  desktops: z.array(DesktopView),
  computer: ComputerView,
  sandboxes: z.array(ComputerView).optional(),
});
export type ComputersView = z.infer<typeof ComputersView>;

export const INSTABOX_KEY_SECRET = "INSTABOX_API_KEY";
export const INSTABOX_DEFAULT_API = "https://api.instabox.sh";
export { DEFAULT_COMPUTER_AUTO_PAUSE_MINUTES };

// ---------------------------------------------------------------------------------------------
// API inputs
// ---------------------------------------------------------------------------------------------

export const ConfirmPairingInput = z.object({ code: z.string().min(1).max(20) });
export type ConfirmPairingInput = z.infer<typeof ConfirmPairingInput>;

export const StartCodingRunInput = z.object({
  agent: CodingAgent,
  prompt: z.string().min(1).max(20_000),
  /** Default: the Bot's execution setting, then an online Desktop, then the Computer. */
  executor: CodingExecutor.optional(),
  desktopId: z.string().optional(),
  /** Desktop: must be in the Desktop allowlist. Computer: a directory under the Bot's working directory. */
  projectDir: z.string().max(1024).optional(),
  auth: BridgeAuth.optional(),
  budgetSeconds: z.number().int().min(10).max(MAX_CODING_RUN_SECONDS).optional(),
});
export type StartCodingRunInput = z.infer<typeof StartCodingRunInput>;

export const CodingRunsQuery = z.object({
  computerId: Id.optional(),
  active: z.literal("1").optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

const folderEdit = {
  account: SandboxAccount,
  computerId: Id,
  folderRevision: z.number().int().min(0),
  folder: SandboxFolder,
};
// A pre-migration folder can still have its original path as its ID.
const folderId = z.string().min(1).max(200);

export const ComputerAction = z.discriminatedUnion("action", [
  z
    .object({ action: z.literal("update-agent"), id: Id, agent: CodingAgent, revision: z.number().int().nonnegative() })
    .strict(),
  z.object({ action: z.literal("remove"), account: SandboxAccount, computerId: Id }),
  z.object({ action: z.literal("add-agent"), id: Id, agent: CodingAgent }),
  z.object({ action: z.literal("remove-agent"), id: Id, agent: CodingAgent }),
  z.object({ action: z.literal("agent"), id: Id, agent: CodingAgent, enabled: z.boolean() }),
  z.object({ action: z.literal("desktop-folder"), desktopId: Id, folder: z.string().min(1).max(1024) }),
  z.object({ action: z.literal("folder"), ...folderEdit, folderId, previous: SandboxFolder }),
  z.object({ action: z.literal("add-folder"), ...folderEdit }),
  z.object({ action: z.literal("remove-folder"), ...folderEdit, folderId }),
  z.object({ account: SandboxAccount.optional(), action: z.enum(["create", "wake", "pause"]) }),
  /** `wake: false` checks only a Computer that runs: a start can cost money. */
  z.object({ account: SandboxAccount.optional(), action: z.literal("detect"), wake: z.boolean().optional() }),
  z.object({
    account: SandboxAccount.optional(),
    action: z.literal("attach"),
    machine: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/),
  }),
]);
export type ComputerAction = z.infer<typeof ComputerAction>;

/** Vendor detection state for a Coding Agent row (F screens). */
export type AgentState = "ready" | "signed-out" | "not-installed" | "blocked" | "unknown";

export function agentState(
  detected: { installed: boolean; login: z.infer<typeof AgentLogin> } | undefined,
  blocked = false,
): AgentState {
  if (blocked) return "blocked";
  if (!detected) return "unknown";
  if (!detected.installed) return "not-installed";
  if (detected.login === "signed_out") return "signed-out";
  return "ready";
}
