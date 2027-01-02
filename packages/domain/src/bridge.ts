import { z } from "zod";
import { ComputerCapabilities, DesktopPlatform, PAIRING_ALPHABET } from "./capabilities";
import { CodingAgent } from "./vendor-policy";

/**
 * Bridge relay protocols v1 and v2: the Zod mirror of docs/architecture/bridge-protocol.md (frozen).
 * The document wins on any disagreement. `DesktopRelay` (packages/harness) parses every daemon
 * frame with these schemas; the fake daemon (`@duckbot/harness/testing`) speaks them too.
 */

export const BRIDGE_PROTOCOL_VERSION = 2 as const;
export const BRIDGE_SUPPORTED_PROTOCOLS = [1, 2] as const;
export const BridgeVersion = z.union([z.literal(1), z.literal(2)]);
export type BridgeVersion = z.infer<typeof BridgeVersion>;
export const BRIDGE_HEARTBEAT_MS = 30_000;
export const BRIDGE_MAX_FRAME_BYTES = 262_144;
export const BRIDGE_HELLO_TIMEOUT_MS = 10_000;
/** Presence: no ping for this long = offline. */
export const BRIDGE_PRESENCE_STALE_MS = 90_000;
/** Exact heartbeat frames (hibernation auto-response matches the text exactly). */
export const BRIDGE_PING_FRAME = '{"v":1,"kind":"ping"}';
export const BRIDGE_PONG_FRAME = '{"v":1,"kind":"pong"}';

export const BridgeCloseCode = {
  normal: 1000,
  badHello: 4400,
  badSignature: 4401,
  revoked: 4403,
  replaced: 4409,
  unsupportedProtocol: 4426,
} as const;

const VERSION_ONE_COMMANDS = [
  "agents.detect",
  "session.start",
  "session.input",
  "session.cancel",
  "projects.list",
] as const;
export const BRIDGE_COMMANDS = [...VERSION_ONE_COMMANDS, "folders.remove", "folders.request", "agents.update"] as const;
/** Reserved names have no executable payload schema until their feature ships. */
export const BridgeReservedCommand = z.enum([
  "view.start",
  "view.control",
  "view.end",
  "trust.revoke",
  "desktop.wake",
  "agents.install",
  "agents.signIn",
]);
export type BridgeReservedCommand = z.infer<typeof BridgeReservedCommand>;
export const BridgeCommandName = z.enum(BRIDGE_COMMANDS);
export type BridgeCommandName = z.infer<typeof BridgeCommandName>;

/** Relay waits this long for each command's `result`. */
export const BRIDGE_COMMAND_DEADLINE_MS: Record<BridgeCommandName, number> = {
  "agents.detect": 15_000,
  "session.start": 15_000,
  "session.input": 10_000,
  "session.cancel": 5_000,
  "projects.list": 10_000,
  "folders.remove": 10_000,
  "folders.request": 10_000,
  "agents.update": 135_000,
};

export const BridgeErrorCode = z.enum([
  "unknown_command",
  "command_disabled",
  "invalid_payload",
  "folder_not_allowed",
  "not_a_git_repo",
  "agent_not_installed",
  "agent_not_signed_in",
  "auth_not_allowed",
  "session_busy",
  "session_not_found",
  "request_not_found",
  "push_blocked",
  "timeout",
  "offline",
  "internal",
]);
export type BridgeErrorCode = z.infer<typeof BridgeErrorCode>;

const B64Url = (len: number) => z.string().regex(new RegExp(`^[A-Za-z0-9_-]{${len}}$`));
export const DesktopId = z.string().regex(/^dsk_[0-9a-z]{26}$/);
export const BridgeRunId = z.string().regex(/^run_[0-9A-Za-z_-]{1,60}$/);
export const DevicePublicKey = B64Url(43);
export const DeviceSignature = B64Url(86);
export const BridgeNonce = B64Url(43);
const EpochMs = z.number().int().nonnegative();

// --- Handshake -----------------------------------------------------------------------------

export const HelloChallenge = z.object({
  v: z.literal(1),
  kind: z.literal("hello.challenge"),
  nonce: BridgeNonce,
  serverTime: EpochMs,
  protocols: z.array(z.number().int()),
});
export type HelloChallenge = z.infer<typeof HelloChallenge>;

export const HelloAuth = z.object({
  v: BridgeVersion,
  kind: z.literal("hello.auth"),
  platform: DesktopPlatform.optional(),
  capabilities: ComputerCapabilities.optional(),
  desktopId: DesktopId,
  signature: DeviceSignature,
  protocol: BridgeVersion,
  appVersion: z.string().max(40),
  name: z.string().min(1).max(80).optional(),
  activeRuns: z.array(BridgeRunId).max(50).default([]),
});
export type HelloAuth = z.infer<typeof HelloAuth>;

export const HelloOk = z.object({
  v: BridgeVersion,
  kind: z.literal("hello.ok"),
  deskConnection: z.string().optional(),
  desktopId: DesktopId,
  heartbeatMs: z.number().int(),
  maxFrameBytes: z.number().int(),
});
export type HelloOk = z.infer<typeof HelloOk>;

/** The exact bytes the daemon signs (protocol §4.2). */
export function bridgeChallengeMessage(desktopId: string, nonce: string, version: BridgeVersion = 1): string {
  return `duckbot-relay-v${version}\n${desktopId}\n${nonce}`;
}

// --- Command payloads ------------------------------------------------------------------------

export const AgentLogin = z.enum(["signed_in", "signed_out", "unknown"]);
export type AgentLogin = z.infer<typeof AgentLogin>;
export const BridgeAuth = z.enum(["api_key", "local_login"]);
export type BridgeAuth = z.infer<typeof BridgeAuth>;
export const BridgeRunMode = z.enum(["interactive", "scheduled"]);
export type BridgeRunMode = z.infer<typeof BridgeRunMode>;

export const DetectedAgent = z.object({
  agent: CodingAgent,
  installed: z.boolean(),
  version: z.string().max(100).optional(),
  latestVersion: z
    .string()
    .regex(/^\d{1,9}\.\d{1,9}\.\d{1,9}$/)
    .optional(),
  updateState: z.enum(["waiting", "updating", "failed"]).optional(),
  updateRevision: z.number().int().optional(),
  login: AgentLogin,
  authMethods: z.array(BridgeAuth).default([]),
});
export type DetectedAgent = z.infer<typeof DetectedAgent>;

export const AgentsDetectPayload = z.object({});
export const AgentsDetectResult = z.object({ agents: z.array(DetectedAgent) });
export type AgentsDetectResult = z.infer<typeof AgentsDetectResult>;

export const AllowedFolder = z.object({
  inheritedFrom: z.string().max(1024).optional(),
  path: z.string().min(1).max(1024),
  name: z.string().min(1).max(200),
});
export type AllowedFolder = z.infer<typeof AllowedFolder>;
export const ProjectsListPayload = z.object({});
export const ProjectsListResult = z.object({
  canRemove: z.boolean().optional(),
  canRequest: z.boolean().optional(),
  folders: z.array(AllowedFolder),
  updatedAt: EpochMs,
});
export type ProjectsListResult = z.infer<typeof ProjectsListResult>;

export const RunBudget = z.object({
  maxSeconds: z
    .number()
    .int()
    .min(10)
    .max(6 * 3600),
  maxTurns: z.number().int().min(1).max(500).optional(),
});
export type RunBudget = z.infer<typeof RunBudget>;

export const SessionStartPayload = z.object({
  runId: BridgeRunId,
  agent: CodingAgent,
  readOnly: z.boolean().optional(),
  projectDir: z.string().min(1).max(1024),
  prompt: z.string().min(1).max(100_000),
  mode: BridgeRunMode,
  auth: BridgeAuth,
  /** Per-Run environment (BYOK key, Secrets). Never logged, stored, or echoed in events. */
  secretEnv: z.record(z.string().regex(/^[A-Z_][A-Z0-9_]*$/), z.string()).default({}),
  budget: RunBudget,
  branch: z.string().min(1).max(200),
  baseRef: z.string().min(1).max(200).default("HEAD"),
  model: z.string().max(100).optional(),
  effort: z.enum(["low", "medium", "high"]).optional(),
  /** Used in place of `effort: "high"`. An older Desktop app ignores the two fields below. */
  exactEffort: z.enum(["xhigh", "max"]).optional(),
  /** Codex only. */
  speed: z.literal("fast").optional(),
});
export type SessionStartPayload = z.infer<typeof SessionStartPayload>;
export const SessionStartResult = z.object({
  runId: BridgeRunId,
  worktree: z.string(),
  branch: z.string(),
  /** Changes 2026-12-11: the Desktop daemon also echoes the agent and auth. */
  agent: CodingAgent.optional(),
  auth: BridgeAuth.optional(),
});
export type SessionStartResult = z.infer<typeof SessionStartResult>;

export const PermissionDecision = z.enum(["allow", "deny", "cancel"]);
export type PermissionDecision = z.infer<typeof PermissionDecision>;
export const SessionInputPayload = z.discriminatedUnion("type", [
  z.object({ runId: BridgeRunId, type: z.literal("message"), text: z.string().min(1).max(100_000) }),
  z.object({
    runId: BridgeRunId,
    type: z.literal("permission"),
    requestId: z.string().min(1).max(128),
    decision: PermissionDecision,
  }),
]);
export type SessionInputPayload = z.infer<typeof SessionInputPayload>;
export const SessionInputResult = z.object({ accepted: z.boolean() });

export const CancelReason = z.enum(["user", "pause_all", "budget", "revoked"]);
export type CancelReason = z.infer<typeof CancelReason>;
export const SessionCancelPayload = z.union([
  z.object({ runId: BridgeRunId, reason: CancelReason }),
  z.object({ all: z.literal(true), reason: CancelReason }),
]);
export type SessionCancelPayload = z.infer<typeof SessionCancelPayload>;
export const SessionCancelResult = z.object({ stopped: z.array(BridgeRunId) });
export type SessionCancelResult = z.infer<typeof SessionCancelResult>;

export const FolderRequest = z.object({
  id: z.uuid(),
  path: AllowedFolder.shape.path,
  surface: z.enum(["web", "mobile", "desktop"]),
  createdAt: EpochMs,
});
export type FolderRequest = z.infer<typeof FolderRequest>;
export const BridgeCommandPayloads = {
  "folders.request": z.union([
    FolderRequest.extend({ action: z.literal("show"), desktopId: DesktopId }).strict(),
    z.object({ action: z.enum(["cancel", "commit"]), desktopId: DesktopId, id: z.uuid() }).strict(),
  ]),
  "agents.detect": AgentsDetectPayload,
  "agents.update": z.object({ agent: CodingAgent }).strict(),
  "session.start": SessionStartPayload,
  "session.input": SessionInputPayload,
  "session.cancel": SessionCancelPayload,
  "folders.remove": z.object({ path: AllowedFolder.shape.path }).strict(),
  "projects.list": ProjectsListPayload,
} as const;
export const BridgeCommandResults = {
  "folders.request": ProjectsListResult,
  "agents.detect": AgentsDetectResult,
  "agents.update": z.object({ version: z.string().regex(/^\d{1,9}\.\d{1,9}\.\d{1,9}$/) }).strict(),
  "session.start": SessionStartResult,
  "session.input": SessionInputResult,
  "session.cancel": SessionCancelResult,
  "folders.remove": ProjectsListResult,
  "projects.list": ProjectsListResult,
} as const;
export type BridgeCommandPayload<N extends BridgeCommandName> = z.input<(typeof BridgeCommandPayloads)[N]>;
export type BridgeCommandResult<N extends BridgeCommandName> = z.infer<(typeof BridgeCommandResults)[N]>;

// --- Events ------------------------------------------------------------------------------------

export const SessionEventType = z.enum(["text", "tool_call", "tool_result", "diff", "status", "stderr"]);
export type SessionEventType = z.infer<typeof SessionEventType>;

export const SessionEventPayload = z.object({
  runId: BridgeRunId,
  seq: z.number().int().min(1),
  type: SessionEventType,
  text: z.string().max(16_384).optional(),
  tool: z.string().max(100).optional(),
  data: z.record(z.string(), z.unknown()).optional(),
});
export type SessionEventPayload = z.infer<typeof SessionEventPayload>;

export const SessionPermissionPayload = z.object({
  runId: BridgeRunId,
  seq: z.number().int().min(1),
  requestId: z.string().min(1).max(128),
  tool: z.string().max(100),
  summary: z.string().max(500),
  /** At most 4000 bytes: the end can be missing. */
  detail: z.string().max(4000).optional(),
  /** Full text of the action. Absent: an older Desktop app, a text that is too long, or not known. */
  command: z.string().max(200_000).optional(),
  /** The other values of the tool call. Sent only together with `command`. */
  input: z.record(z.string(), z.unknown()).optional(),
  /** Folder of the action when it is not the Run folder. `@bot/<id>/…` is in the private folder of the Bot. */
  folder: z.string().max(4096).optional(),
  /**
   * The daemon checked that the action cannot change anything outside the Run folder (sandboxed
   * command with its full text in `detail`, or a file edit in the folder). Absent = not checked.
   */
  contained: z.boolean().optional(),
});
export type SessionPermissionPayload = z.infer<typeof SessionPermissionPayload>;

export const SessionDoneStatus = z.enum(["succeeded", "failed", "cancelled", "timed_out"]);
export type SessionDoneStatus = z.infer<typeof SessionDoneStatus>;
export const SessionDonePayload = z.object({
  runId: BridgeRunId,
  seq: z.number().int().min(1),
  status: SessionDoneStatus,
  exitCode: z.number().int().optional(),
  branch: z.string().max(200).optional(),
  commit: z.string().max(64).optional(),
  pullRequestUrl: z.url().optional(),
  summary: z.string().max(2000).optional(),
  durationMs: z.number().int().nonnegative(),
});
export type SessionDonePayload = z.infer<typeof SessionDonePayload>;

export const UsageSnapshotPayload = z.object({
  agent: CodingAgent,
  source: z.enum(["statusline", "app_server", "cli"]),
  limits: z.array(
    z.object({
      name: z.string().max(20),
      usedPercent: z.number().min(0).max(100),
      resetsAt: EpochMs.optional(),
    }),
  ),
});
export type UsageSnapshotPayload = z.infer<typeof UsageSnapshotPayload>;

export const PresenceUpdatePayload = z.object({ state: z.enum(["online", "asleep"]) });
export const FoldersChangedPayload = ProjectsListResult;
export const SessionsStoppedPayload = z.object({ runIds: z.array(BridgeRunId), by: z.literal("tray") });

export const BridgeEventPayloads = {
  "folders.answer": z.object({ id: z.uuid(), allow: z.boolean() }).strict(),
  "session.event": SessionEventPayload,
  "session.permission": SessionPermissionPayload,
  "session.done": SessionDonePayload,
  "usage.snapshot": UsageSnapshotPayload,
  "presence.update": PresenceUpdatePayload,
  "folders.changed": FoldersChangedPayload,
  "sessions.stopped": SessionsStoppedPayload,
} as const;
export type BridgeEventName = keyof typeof BridgeEventPayloads;
export const BRIDGE_EVENT_NAMES = Object.keys(BridgeEventPayloads) as BridgeEventName[];

// --- Envelope ----------------------------------------------------------------------------------

const commandFields = {
  kind: z.literal("command"),
  id: z.string().min(1).max(64),
  payload: z.unknown(),
  deadlineMs: z.number().int(),
};
export const BridgeCommandFrame = z.discriminatedUnion("v", [
  z.object({ ...commandFields, v: z.literal(1), name: z.enum(VERSION_ONE_COMMANDS) }),
  z.object({ ...commandFields, v: z.literal(2), name: z.union([BridgeCommandName, BridgeReservedCommand]) }),
]);
export type BridgeCommandFrame = z.infer<typeof BridgeCommandFrame>;

export const BridgeError = z.object({ code: z.string(), message: z.string().max(500) });
export type BridgeError = z.infer<typeof BridgeError>;

export const BridgeResultFrame = z.union([
  z.object({ v: BridgeVersion, kind: z.literal("result"), id: z.string(), ok: z.literal(true), payload: z.unknown() }),
  z.object({ v: BridgeVersion, kind: z.literal("result"), id: z.string(), ok: z.literal(false), error: BridgeError }),
]);
export type BridgeResultFrame = z.infer<typeof BridgeResultFrame>;

export const BridgeEventFrame = z.object({
  v: BridgeVersion,
  kind: z.literal("event"),
  name: z.string(),
  payload: z.unknown(),
  at: EpochMs,
});
export type BridgeEventFrame = z.infer<typeof BridgeEventFrame>;

/** Any frame the daemon may send after the handshake. */
export const DaemonFrame = z.union([
  HelloAuth,
  BridgeResultFrame,
  BridgeEventFrame,
  z.object({ v: z.literal(1), kind: z.literal("ping") }),
]);
export type DaemonFrame = z.infer<typeof DaemonFrame>;

// --- Pairing (HTTP) -----------------------------------------------------------------------------

export const PairingStartRequest = z.object({
  publicKey: DevicePublicKey,
  name: z.string().min(1).max(80),
  platform: DesktopPlatform,
  appVersion: z.string().max(40),
});
export type PairingStartRequest = z.infer<typeof PairingStartRequest>;

export const PairingStartResponse = z.object({
  pairingId: z.string(),
  code: z.string().length(8),
  expiresAt: EpochMs,
  pollAfterMs: z.number().int(),
});
export type PairingStartResponse = z.infer<typeof PairingStartResponse>;

export const PairingPollResponse = z.discriminatedUnion("status", [
  z.object({ status: z.literal("pending") }),
  z.object({ status: z.literal("paired"), desktopId: DesktopId }),
  z.object({ status: z.literal("expired") }),
]);
export type PairingPollResponse = z.infer<typeof PairingPollResponse>;

export const AutoPairResponse = z.object({ desktopId: DesktopId, status: z.literal("paired") });

/** Normalize a typed Pairing code: upper-case, no spaces or dashes. */
export function normalizePairingCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]/g, "");
}

export function isPairingCode(input: string): boolean {
  const code = normalizePairingCode(input);
  return code.length === 8 && [...code].every((c) => PAIRING_ALPHABET.includes(c));
}

/** `ABCD2345` -> `ABCD-2345`. */
export function formatPairingCode(code: string): string {
  const c = normalizePairingCode(code);
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}
