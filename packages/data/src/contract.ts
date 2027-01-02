import {
  ActiveWork,
  ChatFile,
  MakePictureAgainInput,
  PictureOptions,
  PictureView,
  SpeechVoice,
  MAX_CALL_CHARS,
  CallEnd,
  Transcription,
  UploadChatFile,
  AutoPairResponse,
  CodingRun,
  CodingRunDetail,
  ScreenRequest,
  ScreenReply,
  ComputerAction,
  EditComputer,
  ComputersView,
  ComputerView,
  ConfirmPairingInput,
  ConversationSummary,
  DataDownload,
  DesktopView,
  DesktopFolderAction,
  PairingPollResponse,
  PairingStartRequest,
  PairingStartResponse,
  StartCodingRunInput,
  AddMcpServerInput,
  AddVendorInput,
  AppCatalogItem,
  APP_CATALOG,
  SharedSkill,
  AppConnection,
  AppDetails,
  AppConnectLink,
  Approval,
  ApprovalStatus,
  Bot,
  BotCharacter,
  BotDeletion,
  BotSettings,
  SetBotBrainInput,
  ChatMessage,
  ComposerSuggestion,
  ConfirmMcpToolsInput,
  ConnectAppInput,
  ConnectMcpAppInput,
  CreateSecretRequestInput,
  ActivityDayView,
  ActivityQuery,
  DeskItem,
  DeskItemType,
  DeskView,
  LoggedInDevice,
  LongTermMemoryEntry,
  MarkReadInput,
  MemoryChangelogEntry,
  MemoryContentInput,
  MemoryExportFile,
  MemoryExportFormat,
  MemorySummary,
  MessageReactions,
  MissedRun,
  MissedRunAction,
  DeviceRemoved,
  DeviceSaved,
  NotificationDevice,
  NotificationSettings,
  ProfileEntry,
  AccountPause,
  DisconnectAppAccountInput,
  RenameAppAccountInput,
  ProfileProposal,
  PushSubscriptionInput,
  RegisterDeviceInput,
  RemoveDeviceInput,
  RemovePushSubscriptionInput,
  ReportDeviceInput,
  ReportDeviceResult,
  SwitchDeviceInput,
  ResolveProposalInput,
  Routine,
  RoutineDetail,
  RoutinesView,
  RunNowStatus,
  RunRecord,
  SetProfileEntryInput,
  SetReactionInput,
  SurfaceMessageReactions,
  TaskStatus,
  TaskView,
  TestNotificationResult,
  UpdateNotificationSettingsInput,
  VapidKeyResponse,
  InfisicalConfigInput,
  InstallSkillInput,
  McpClientRequest,
  McpServerInfo,
  McpSignIn,
  McpSignInAgainInput,
  McpSignInCallback,
  McpSignInStatus,
  ModelCatalog,
  ModelFavorites,
  ModelSlots,
  SetModelFavoriteInput,
  OnboardingAction,
  OnboardingState,
  ResolveApprovalInput,
  SaveSecretInput,
  SecretMetadata,
  SecretRequest,
  Skill,
  SkillChecks,
  SkillFileText,
  SkillReview,
  SkillReviewInput,
  SkillReviewRequest,
  AdminSkill,
  InstallSource,
  SkillComparison,
  CatalogSkill,
  CatalogChange,
  SkillRepository,
  SkillUpdate,
  SuggestionTrigger,
  TurnState,
  UpdateAccountInput,
  EmailSettingsView,
  ConnectEmail,
  ConnectTelegramInput,
  TelegramActionResult,
  TelegramSettingsView,
  UpdateTelegramSettingsInput,
  UpdateEmailSettingsInput,
  UpdateBotSettingsInput,
  UpdatePolicyInput,
  UpdateVendorInput,
  UsageView,
  User,
  VaultBackend,
  VaultStatus,
  VendorEntry,
  AddCustomProviderInput,
  CancelCustomProviderInput,
  ChangeCustomProviderInput,
  CustomProviderResult,
  ChannelState,
  ChannelView,
  ContinueRoundsInput,
  CreateChannelInput,
  CreateGroupInput,
  Delegation,
  DelegationAction,
  GroupState,
  GroupView,
  NameDeviceInput,
  NewBotInput,
  PauseBotInput,
  PostGroupMessageInput,
  PostReplyInput,
  PostThreadInput,
  Report,
  SetLabelsInput,
  SetSubscriptionsInput,
  ThreadDetail,
  UpdateBotInput,
  UpdateChannelInput,
  UpdateGroupInput,
  UpdateLongTermInput,
  ConsentDecision,
  ConsentInfo,
  ConsentResult,
  ControlPlaneClient,
  LinkTaskThreadInput,
  MoveTaskInput,
  NewTaskInput,
  UpdateTaskInput,
} from "@duckbot/domain";
import { z } from "zod";
import { GenUiFormResult, GenUiFormSubmission } from "./genui";

/**
 * The typed HTTP contract between every Surface (web, Desktop, mobile) and the Worker
 * (`apps/web`). The Worker validates requests and responses against these schemas; clients
 * use them through `createApiClient`. See packages/data/README.md for the full protocol.
 *
 * All paths are relative to the API origin. Path parameters use `:name`. `:bot` is a Bot slug
 * that the server resolves inside the session User's own Bots only.
 */

export const ApiErrorBody = z.object({
  error: z.object({
    code: z.enum([
      "bad_request",
      "unauthorized",
      "forbidden",
      "not_found",
      "conflict",
      "model_key_missing",
      "rate_limited",
      "internal",
      // M3 Desktop Pairing (docs/architecture/bridge-protocol.md section 3.3).
      "invalid_code",
      "expired_code",
    ]),
    message: z.string(),
    /** Seconds until the User can try again (`rate_limited`). */
    retryAfterSeconds: z.number().int().min(0).optional(),
    /** A more exact cause, for example `quota_reached`, `key_rejected`, or `model_stopped`. An older app ignores it. */
    reason: z.string().optional(),
    /** With the reason `account_stopped`: the date on which the server deletes the account. */
    finalDate: z.iso.datetime().optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBody>;
export type ApiErrorCode = ApiErrorBody["error"]["code"];

export const Ok = z.object({ ok: z.literal(true) });

export const MeResponse = z.object({
  user: User,
  bots: z.array(Bot),
  /** True once a Model BYOK Key exists in Vault and the Main Model slot is set. */
  hasModelKey: z.boolean(),
  onboardingDone: z.literal(true).optional(),
  /** This server has `Delete account`. */
  canDeleteAccount: z.boolean().optional(),
  canAdmin: z.literal(true).optional(),
});
export type MeResponse = z.infer<typeof MeResponse>;

const chatPage = z
  .string()
  .regex(/^(latest|(?:before|after):[0-9]{1,15}|around:[^\s]{1,128})$/)
  .optional();
export const MessagesQuery = z.object({
  page: z.union([chatPage, z.string().regex(/^call:[0-9a-f-]{36}$/i)]),
  thread: z.string().min(1).max(128).optional(),
});

export const WsTicketResponse = z.object({
  /** Single-use ticket, valid for 60 seconds. Append as `?ticket=` to the WebSocket URL. */
  ticket: z.string(),
  expiresAt: z.string(),
});
export type WsTicketResponse = z.infer<typeof WsTicketResponse>;

export const ApprovalsQuery = z.object({ status: ApprovalStatus.optional() });

/** `keepValue`: take the Secret out of the list only. Its value stays in Infisical. */
export const DeleteSecretQuery = z.object({ keepValue: z.literal("1").optional() });
export const TurnsQuery = z.object({
  page: chatPage,
  thread: z.string().min(1).max(128).optional(),
  /** Only this Run and its continuations, in any thread of the Bot. */
  run: z.string().min(1).max(128).optional(),
});
export const DeskQuery = z.object({
  bot: z.string().optional(),
  type: DeskItemType.optional(),
  /** A Desktop app asks: it is open, and it shows the test in the answer. */
  desktop: z.literal("1").optional(),
  deskConnection: z.string().uuid().optional(),
  /** See `KNOWS_DATA_DOWNLOAD`. */
  downloads: z.string().optional(),
});
/** M2 query shapes. */
export const ChangelogQuery = z.object({
  run: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});
export const LongTermQuery = z.object({ q: z.string().max(200).optional() });
/** The ID keeps a late second request away from a new Bot with the same name. */
export const DeleteBotQuery = z.object({ id: z.string().optional() });
export const ExportQuery = z.object({ format: MemoryExportFormat.default("markdown") });
export const RoutinesQuery = z.object({
  bot: z.string().optional(),
  /** ISO start of the agenda window (default: start of today, User time). */
  from: z.string().optional(),
  /** ISO end of the agenda window (default: `from` + 7 days). */
  to: z.string().optional(),
});
export const RunsQuery = z.object({
  routine: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});
export const TasksListQuery = z.object({
  bot: z.string().optional(),
  status: TaskStatus.optional(),
  /** M7 board filter. */
  label: z.string().max(40).optional(),
});
/** M7 consent screen query (`client_id` and `scope` of the signed OAuth query). */
export const ConsentInfoQuery = z.object({
  client_id: z.string().min(1).max(200),
  scope: z.string().max(1000).optional(),
});
export { ActivityQuery };
export const DreamNowResponse = z.object({ outcome: z.enum(["done", "skipped-empty", "off", "already", "run-limit"]) });
export const ReviewRoutineInput = z.object({ prompt: z.string().min(1).max(4000) });
export const RunRoutineResponse = z.object({ runId: z.string(), status: RunNowStatus });
export const UsageQuery = z.object({
  ring: z.literal("1").optional(),
  days: z.coerce.number().int().min(1).max(31).optional(),
});
export const SuggestionsQuery = z.object({ trigger: SuggestionTrigger, q: z.string().max(64).optional() });

/** `request_secret` from a Surface (for example the Settings `Apps` or `MCP` screens). */
export const CreateSecretRequestBody = CreateSecretRequestInput.extend({
  /** Bot slug the card belongs to. */
  bot: z.string().min(1).max(64),
});

export const AppsResponse = z.object({
  /** False until a Composio BYOK Key is in Vault (`COMPOSIO_API_KEY`). */
  configured: z.boolean(),
  catalog: z.array(AppCatalogItem),
  connections: z.array(AppConnection),
  /** Only after a refresh: a sign-in to one of these Apps finished, but the App has five accounts. Nothing was added. */
  notAdded: z.array(z.string()).optional(),
});
export type AppsResponse = z.infer<typeof AppsResponse>;

export const AppsWebhookResponse = z.object({
  /** Paste into Composio as the Trigger webhook URL. Signing secret goes in Vault as `COMPOSIO_WEBHOOK_SECRET`. */
  url: z.string(),
});

export const StopRunResponse = z.object({ stopped: z.boolean() });
export const PauseAllResponse = z.object({
  stopped: z.number().int().min(0),
  /** Names of the computers that did not confirm the stop of their Runs. */
  computersNotAnswered: z.array(z.string()).default([]),
  /** Names of the Bots whose Runs were not paused, because the Bot did not answer. */
  botsNotAnswered: z.array(z.string()).default([]),
});
export type PauseAllResponse = z.infer<typeof PauseAllResponse>;
export const SetDefaultBackendInput = z.object({ backend: VaultBackend });
export const DesktopExchangeInput = z.object({ code: z.string().regex(/^[A-Za-z0-9_-]{16,256}$/) });
export const DesktopExchangeResponse = z.object({ ok: z.literal(true), userId: z.string() });

/** M5: result of `delegate_task` / Reassign. */
export const DelegateResult = z.object({
  status: z.enum(["started", "refused"]),
  message: z.string(),
  delegationId: z.string().optional(),
});
export const DelegationActionResponse = z.object({
  delegation: Delegation.nullable(),
  /** Reassign: the new handoff (started or refused). */
  result: DelegateResult.nullable(),
});
export const PostThreadResponse = z.object({ threadId: z.string() });

interface RouteDef<
  M extends "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  P extends string,
  B extends z.ZodType | undefined,
  R extends z.ZodType,
> {
  method: M;
  path: P;
  body: B;
  response: R;
  /** Short purpose, mirrored in README. */
  summary: string;
}

function route<
  M extends "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  P extends string,
  B extends z.ZodType | undefined,
  R extends z.ZodType,
>(def: RouteDef<M, P, B, R>): RouteDef<M, P, B, R> {
  return def;
}

/** The ID of the picture now. */
const AccountPictureResponse = z.object({ picture: z.uuid().nullable() });

/** Every HTTP route the Worker implements in this wave. */
export const SharedBot = Bot.pick({ name: true, character: true }).extend({
  instructions: z.string(),
  apps: z.array(z.string()).optional(),
  skills: z.array(SharedSkill),
  routines: z.array(Routine.pick({ title: true, prompt: true, schedule: true, timezone: true })),
});
export const readyTopics = ["Start here", "Email and calendar", "Code", "Home and money"] as const;
const requiredText = (max: number) => z.string().trim().min(1).max(max);
const uniqueIds = (ids: string[]) => new Set(ids).size === ids.length;
export const ReadyDraft = z.object({
  character: BotCharacter,
  name: requiredText(80),
  description: requiredText(320),
  details: requiredText(600).optional(),
  instructions: requiredText(4000),
  topic: z.enum(readyTopics),
  place: z.number().int().positive().max(999),
  limits: z.array(requiredText(240)).max(12),
  apps: z
    .array(
      z.object({
        toolkit: z.string().refine((id) => APP_CATALOG.some((app) => app.toolkit === id)),
        need: z.enum(["Needed", "Optional"]),
        purpose: requiredText(160).optional(),
      }),
    )
    .max(20)
    .refine((rows) => uniqueIds(rows.map((row) => row.toolkit))),
  skills: z.array(requiredText(100)).max(10).refine(uniqueIds),
  routines: SharedBot.shape.routines.max(20),
  examples: z
    .array(z.object({ question: requiredText(500), expected: requiredText(500), fixture: z.string().trim().max(2000) }))
    .min(1)
    .max(10),
});
export type ReadyDraft = z.infer<typeof ReadyDraft>;
export const ReadyPublication = ReadyDraft.pick({
  details: true,
  description: true,
  topic: true,
  place: true,
  limits: true,
  apps: true,
}).extend({
  snapshot: SharedBot,
  questions: z.array(z.string()),
  changes: requiredText(500),
});
export const AdminBot = z.object({
  id: z.string(),
  revision: z.string(),
  version: z.number(),
  live: z.boolean(),
  off: z.boolean(),
  added: z.number().default(0),
  used: z.number().default(0),
  removed: z.number().default(0),
  holders: z.number().default(0),
  draft: ReadyDraft,
  test: z
    .object({ at: z.string(), results: z.array(z.object({ answer: z.string(), passed: z.boolean() })) })
    .nullable(),
});
export type AdminBot = z.infer<typeof AdminBot>;
const readyVersion = z.strictObject({ id: z.uuid(), revision: z.uuid() });
export const ReadyChange = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("create"), draft: ReadyDraft }),
  readyVersion.extend({ action: z.literal("save"), draft: ReadyDraft }),
  readyVersion.extend({ action: z.literal("off") }),
  readyVersion.extend({ action: z.literal("test") }),
  readyVersion.extend({ action: z.literal("publish"), changes: requiredText(500) }),
]);
export const ShareId = z.string().regex(/^[a-f0-9]{64}$/);
const ShareLink = z.object({
  id: ShareId,
  url: z.string(),
  version: ShareId,
  apps: z.array(z.string()),
  copies: z.number().int().nonnegative(),
});
const requestedApps = z
  .array(z.string().refine((id) => APP_CATALOG.some((app) => app.toolkit === id)))
  .max(100)
  .optional();
export const ShareInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("check"), apps: requestedApps }),
  z.object({
    action: z.literal("publish"),
    update: z.object({ id: ShareId, version: ShareId }).optional(),
    apps: requestedApps,
    revision: ShareId,
    remove: z.array(z.string().max(120)).max(500),
  }),
  z.object({ action: z.literal("stop"), id: ShareId }),
]);
const ShareResult = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("check"),
    revision: ShareId,
    issues: z.array(z.object({ kind: z.string(), section: z.string(), required: z.boolean() })),
  }),
  z.object({ action: z.literal("saved"), link: ShareLink.nullable() }),
]);

const BackupSummary = z.object({ id: z.string(), created: z.number(), release: z.string(), migration: z.string() });

export const API = {
  getShare: route({
    method: "GET",
    path: "/api/bots/:bot/share",
    body: undefined,
    response: ShareLink.nullable(),
    summary: "Get the link and copy count of this Bot.",
  }),
  changeShare: route({
    method: "POST",
    path: "/api/bots/:bot/share",
    body: ShareInput,
    response: ShareResult,
    summary: "Check a Bot, share a fixed version or stop sharing.",
  }),
  copyUpdate: route({
    method: "PATCH",
    path: "/api/bots/:bot/share",
    body: z.discriminatedUnion("action", [
      z.object({ action: z.literal("preview") }),
      z.object({ action: z.literal("accept"), version: ShareId, edited: z.boolean() }),
    ]),
    response: z
      .object({
        version: ShareId,
        changes: z.string().optional(),
        edited: z.boolean(),
        instructions: z.string().nullable(),
        skills: SharedBot.shape.skills,
        routines: SharedBot.shape.routines,
        apps: z.array(z.string()),
        removed: z.array(z.string()),
      })
      .nullable(),
    summary: "Review or accept a fixed version for this Bot Copy.",
  }),
  readyBots: route({
    method: "GET",
    path: "/api/ready-bots",
    body: undefined,
    response: z.array(ReadyPublication.extend({ id: z.uuid(), version: z.number().int().positive() })),
    summary: "List published Bots without test data.",
  }),
  addReadyBot: route({
    method: "POST",
    path: "/api/ready-bots",
    body: z.strictObject({
      id: z.uuid(),
      version: z.number().int().positive(),
      name: Bot.shape.name,
      after: Bot.shape.id.optional(),
    }),
    response: Bot,
    summary: "Add a published Bot. Confirm another copy with the previous Bot ID.",
  }),
  addCopy: route({
    method: "POST",
    path: "/api/share/:id",
    body: z.strictObject({ name: Bot.shape.name.optional(), version: ShareId }),
    response: Bot,
    summary: "Add the fixed version once for the signed-in User.",
  }),
  readShare: route({
    method: "GET",
    path: "/api/share/:id",
    body: undefined,
    response: SharedBot.extend({ version: ShareId, makerName: Bot.shape.makerName }),
    summary: "Read the shared version after sign-in.",
  }),
  // Generative UI (M4): a submitted OpenUI form passes server Zod before the chat uses it.
  submitGenUiForm: route({
    method: "POST",
    path: "/api/genui/forms",
    body: GenUiFormSubmission,
    response: GenUiFormResult,
    summary:
      "Validate an OpenUI form (`{ formName, fields: { name: { value } } }`). Returns values and the message line.",
  }),
  uploadChatFile: route({
    method: "POST",
    path: "/api/bots/:bot/attachments",
    body: UploadChatFile,
    response: ChatFile,
    summary: "Upload a file for a Bot.",
  }),
  chatFile: route({
    method: "GET",
    path: "/api/bots/:bot/attachments",
    body: undefined,
    response: z.instanceof(Blob),
    summary: "The bytes of one file (`?id=`), not JSON. Use `ApiClient.chatFile`.",
  }),
  removeChatFile: route({
    method: "DELETE",
    path: "/api/bots/:bot/attachments",
    body: ChatFile.pick({ id: true }),
    response: z.object({ ok: z.literal(true) }),
    summary: "Remove a file from a draft.",
  }),
  liveTools: route({
    method: "GET",
    path: "/api/bots/:bot/live",
    body: undefined,
    response: z.array(
      z.object({ name: z.string(), description: z.string(), inputSchema: z.record(z.string(), z.unknown()) }),
    ),
    summary: "Tools of this Bot for the Realtime Model.",
  }),
  liveAction: route({
    method: "PATCH",
    path: "/api/bots/:bot/live",
    body: z.strictObject({
      id: z.string().regex(/^[a-zA-Z0-9_-]{1,200}$/),
      name: z
        .string()
        .regex(/^[a-zA-Z0-9_-]{1,128}$/)
        .optional(),
      args: z.record(z.string(), z.unknown()).optional(),
      stop: z.boolean().optional(),
    }),
    response: z.object({
      waiting: z.boolean().optional(),
      approvalId: z.string().optional(),
      result: z.string().optional(),
    }),
    summary: "Start, check or stop one Live Call action.",
  }),
  liveToken: route({
    method: "POST",
    path: "/api/bots/:bot/live",
    body: z.strictObject({ words: z.string().max(MAX_CALL_CHARS) }).optional(),
    response: z.object({
      token: z.string().min(1),
      expiresAt: z.number(),
      model: z.string(),
      context: z.string().optional(),
    }),
    summary: "A short-lived credential for one Live Call.",
  }),
  saveCall: route({
    method: "PUT",
    path: "/api/bots/:bot/live",
    body: z
      .strictObject({ words: z.string().trim().max(MAX_CALL_CHARS), call: CallEnd.optional() })
      .refine((input) => input.call || input.words.length > 0),
    response: z.object({ id: z.string() }),
    summary: "Save the words of a completed Live Call in chat.",
  }),
  transcribe: route({
    method: "POST",
    path: "/api/bots/:bot/transcriptions",
    body: undefined,
    response: Transcription,
    summary: "The words of one recording. The body is the audio, not JSON. Use `ApiClient.transcribe`.",
  }),
  readAloud: route({
    method: "POST",
    path: "/api/bots/:bot/messages/:id/speech",
    body: undefined,
    response: z.instanceof(Blob),
    summary: "The audio of one saved Bot reply (MP3, not JSON). Use `ApiClient.readAloud`.",
  }),
  readGroupReply: route({
    method: "POST",
    path: "/api/groups/:group/messages/:id/speech",
    body: undefined,
    response: z.instanceof(Blob),
    summary: "As `readAloud`, for a Bot message of a Group.",
  }),
  readChannelReply: route({
    method: "POST",
    path: "/api/channels/:channel/messages/:id/speech",
    body: undefined,
    response: z.instanceof(Blob),
    summary: "As `readAloud`, for a Bot post or reply of a Channel.",
  }),
  backups: route({
    method: "GET",
    path: "/api/backups",
    body: undefined,
    response: z.array(BackupSummary),
    summary: "List checked backups for the owner.",
  }),
  backup: route({
    method: "GET",
    path: "/api/backups/:id",
    body: undefined,
    response: BackupSummary,
    summary: "Read the details of a checked backup.",
  }),
  startBackup: route({
    method: "POST",
    path: "/api/backups",
    body: z.object({}),
    response: BackupSummary,
    summary: "Make and check a backup.",
  }),
  health: route({
    method: "GET",
    path: "/api/health",
    body: undefined,
    response: z.object({
      ok: z.literal(true),
      server: z.literal("Duck Bot"),
      version: z.string(),
      minAppVersion: z.string(),
      migrations: z.enum(["current", "missing", "unavailable", "timeout"]),
      bindings: z.enum(["ready", "missing"]),
      push: z.enum(["on", "off"]),
      email: z.enum(["on", "off"]),
    }),
    summary: "Liveness, app compatibility and installation checks. No auth.",
  }),
  skillCatalog: route({
    method: "GET",
    path: "/api/skill-catalog",
    body: undefined,
    response: z.array(CatalogSkill),
    summary: "Read published Skills in rank order.",
  }),
  adminBots: route({
    method: "GET",
    path: "/api/admin/bots",
    body: undefined,
    response: z.array(AdminBot),
    summary: "Read the latest drafts and tests as the owner.",
  }),
  changeReadyBot: route({
    method: "POST",
    path: "/api/admin/bots",
    body: ReadyChange,
    response: AdminBot,
    summary: "Save, test or publish a ready-made Bot as the owner.",
  }),
  adminSkills: route({
    method: "GET",
    path: "/api/admin/skills",
    body: undefined,
    response: z.array(AdminSkill),
    summary: "Read all catalog entries as the owner.",
  }),
  compareSkill: route({
    method: "GET",
    path: "/api/admin/skill-comparison",
    body: undefined,
    response: SkillComparison.nullable(),
    summary: "Compare a public Skill with a draft or the default branch (`?compare=id&target=id`).",
  }),
  changeCatalog: route({
    method: "POST",
    path: "/api/admin/skills",
    body: CatalogChange,
    response: AdminSkill,
    summary: "Create, edit, publish or hide a Skill as the owner.",
  }),
  setInstallSource: route({
    method: "PATCH",
    path: "/api/admin/skills",
    body: InstallSource,
    response: InstallSource,
    summary: "Choose one install count for every public Skill.",
  }),
  adminAnalytics: route({
    method: "GET",
    path: "/api/admin/analytics/:period",
    body: undefined,
    response: z.object({
      updatedAt: z.iso.datetime(),
      activitySince: z.iso.date(),
      features: z.array(z.object({ label: z.string(), count: z.number() })),
      starts: z.array(z.object({ label: z.string(), count: z.number() })),
      apps: z.array(z.object({ label: z.string(), count: z.number() })),
      topBots: z.array(z.object({ label: z.string(), count: z.number() })),
      topSkills: z.array(z.object({ label: z.string(), count: z.number() })),
      total: z.number(),
      active: z.number(),
      today: z.number(),
      week: z.number(),
      joined: z.number(),
      runs: z.number(),
      failed: z.number(),
      previous: z.object({ active: z.number(), joined: z.number(), runs: z.number(), failed: z.number() }),
      services: z.array(
        z.object({
          label: z.enum(["Chat", "Routines", "Email", "Notifications"]),
          state: z.enum(["Working", "Slow", "No data yet"]),
          duration: z.number().nonnegative().nullable(),
        }),
      ),
      reasons: z.array(z.object({ label: z.string(), count: z.number() })),
      days: z.array(z.object({ date: z.iso.date(), active: z.number(), joined: z.number(), failed: z.number() })),
      cohorts: z.array(z.object({ date: z.iso.date(), users: z.number(), weeks: z.array(z.number()) })),
    }),
    summary: "Daily counts and weekly returns for the service owner.",
  }),
  me: route({
    method: "GET",
    path: "/api/me",
    body: undefined,
    response: MeResponse,
    summary: "Session User, their Bots, and whether a Model BYOK Key exists.",
  }),
  userActivity: route({
    method: "POST",
    path: "/api/me",
    body: undefined,
    response: Ok,
    summary: "The User opens a Surface or a notification.",
  }),
  updateMe: route({
    method: "PATCH",
    path: "/api/me",
    body: UpdateAccountInput,
    response: User,
    summary: "Update name, IANA timezone, or Theme (`light`, `dark`, `system`) (Settings Account).",
  }),
  accountPicture: route({
    method: "GET",
    path: "/api/me/picture",
    body: undefined,
    response: z.instanceof(Blob),
    summary: "The bytes of the account picture (`?id=` from `User.picture`), not JSON. Use `ApiClient.accountPicture`.",
  }),
  setAccountPicture: route({
    method: "PUT",
    path: "/api/me/picture",
    body: undefined,
    response: AccountPictureResponse,
    summary:
      "Save or replace the account picture. The body is the picture, not JSON. Use `ApiClient.setAccountPicture`.",
  }),
  dataDownload: route({
    method: "GET",
    path: "/api/me/data-download",
    body: undefined,
    response: DataDownload,
    summary: "State of `Download your data`: no file, in preparation with its progress, ready, or failed.",
  }),
  startDataDownload: route({
    method: "POST",
    path: "/api/me/data-download",
    body: undefined,
    response: DataDownload,
    summary:
      "Prepare one ZIP file with all data of the account, in the background. During the work it gives the same state. A new file replaces the old one. Needs a sign-in from the last day.",
  }),
  stopDataDownload: route({
    method: "DELETE",
    path: "/api/me/data-download",
    body: undefined,
    response: DataDownload,
    summary: "`Stop` (`?id=`): end the work and delete each part of the file. A ready file stays.",
  }),
  dataDownloadFile: route({
    method: "GET",
    path: "/api/me/data-download/file",
    body: undefined,
    response: z.instanceof(Blob),
    summary:
      "The ZIP file (`?id=`), not JSON. 404 after 7 days and for a different User. Needs a sign-in from the last day. Use `ApiClient.dataDownloadUrl`.",
  }),
  accountDeletion: route({
    method: "GET",
    path: "/api/me/deletion",
    body: undefined,
    response: z.object({
      bots: z.number().int().min(0),
      secrets: z.number().int().min(0),
      finalDate: z.iso.datetime(),
    }),
    summary:
      "What `Delete account` takes away, and the final date if it starts now. 404 without `canDeleteAccount` of `me`.",
  }),
  deleteAccount: route({
    method: "POST",
    path: "/api/me/deletion",
    body: z.object({ email: z.string().max(320) }),
    response: z.object({ finalDate: z.iso.datetime() }),
    summary:
      "Stop the account at once and log out all devices. The data stays until the final date. The body has the email of the account. Needs a sign-in from the last day.",
  }),
  keepAccount: route({
    method: "POST",
    path: "/api/me/deletion/keep",
    body: undefined,
    response: z.object({ ok: z.literal(true) }),
    summary:
      "`Keep account`: opens a stopped account again. Works in a stopped account, and also without `canDeleteAccount`. 409 with the reason `account_removed_soon` at and after the final date.",
  }),
  removeAccountPicture: route({
    method: "DELETE",
    path: "/api/me/picture",
    body: undefined,
    response: AccountPictureResponse,
    summary: "Remove the account picture.",
  }),
  listBots: route({
    method: "GET",
    path: "/api/bots",
    body: undefined,
    response: z.array(Bot),
    summary: "Bots owned by the session User. Phase 1: one Chief of Staff.",
  }),
  getBot: route({
    method: "GET",
    path: "/api/bots/:bot",
    body: undefined,
    response: Bot,
    summary: "One Bot by slug.",
  }),
  listMessages: route({
    method: "GET",
    path: "/api/bots/:bot/messages",
    body: undefined,
    response: z.array(ChatMessage),
    summary: "Persisted messages of a chat thread (`?thread=`, default `main`).",
  }),
  setReaction: route({
    method: "PUT",
    path: "/api/bots/:bot/messages/:id/reaction",
    body: SetReactionInput,
    response: MessageReactions,
    summary: "The one Reaction of the User on a message of the direct chat. `null` removes it. It starts no Turn.",
  }),
  makePictureAgain: route({
    method: "POST",
    path: "/api/bots/:bot/pictures/:id",
    body: MakePictureAgainInput,
    response: PictureView,
    summary: "`Try again` or `Make again`: one new call for one picture. The answer comes before the picture.",
  }),
  closePicture: route({
    method: "DELETE",
    path: "/api/bots/:bot/pictures/:id",
    body: undefined,
    response: Ok,
    summary: "Remove the card without an Image Model (`Not now`), or stop the call of `Try again` or `Make again`.",
  }),
  wsTicket: route({
    method: "POST",
    path: "/api/bots/:bot/ws-ticket",
    body: undefined,
    response: WsTicketResponse,
    summary: "Single-use WebSocket ticket for bearer clients (Desktop, mobile).",
  }),
  listApprovals: route({
    method: "GET",
    path: "/api/bots/:bot/approvals",
    body: undefined,
    response: z.array(Approval),
    summary: "Approvals from the server ApprovalStore (`?status=`).",
  }),
  resolveApproval: route({
    method: "POST",
    path: "/api/bots/:bot/approvals/:id",
    body: ResolveApprovalInput,
    response: Approval,
    summary:
      "Approve, deny, or approve with `editedArgs`. `Which account?` takes `account`, the ID of the selected App Account. A Routine card takes `choice`, the index of the selected time, and the approval creates the Routine. The response is the confirmed server state; the run continues when every Approval of it is answered.",
  }),
  listTurns: route({
    method: "GET",
    path: "/api/bots/:bot/turns",
    body: undefined,
    response: z.array(TurnState),
    summary:
      "Worked Traces (one per turn, with steps) of a chat thread (`?thread=`, default `main`), or of one Run (`?run=`).",
  }),
  activeWork: route({
    method: "GET",
    path: "/api/bots/:bot/work",
    body: undefined,
    response: z.array(ActiveWork),
    summary: "Work that did not end yet, in all threads of a Bot, newest first (Work Panel).",
  }),
  stopRun: route({
    method: "POST",
    path: "/api/bots/:bot/runs/:runId/stop",
    body: undefined,
    response: StopRunResponse,
    summary: "Stop one working or waiting turn (round Stop button from any Surface).",
  }),
  pauseAll: route({
    method: "POST",
    path: "/api/runs/pause-all",
    body: undefined,
    response: PauseAllResponse,
    summary: "Kill switch: stop every active turn and Run of every Bot of the User now.",
  }),
  getBotSettings: route({
    method: "GET",
    path: "/api/bots/:bot/settings",
    body: undefined,
    response: BotSettings,
    summary: "Bot Panel settings: Brain overrides, Policy, Heartbeat, Run budget, Mode, toggles.",
  }),
  updateBotSettings: route({
    method: "PATCH",
    path: "/api/bots/:bot/settings",
    body: UpdateBotSettingsInput,
    response: BotSettings,
    summary:
      "Change Heartbeat, Run budget, execution, or App/Skill/MCP toggles. `appAccountChoices` changes only the App Accounts in it.",
  }),
  allowAppAccount: route({
    method: "POST",
    path: "/api/bots/:bot/settings",
    body: z.strictObject({
      app: z.string().regex(/^[a-z0-9_-]{1,64}$/),
      accountId: z.string().regex(/^[a-z][\w-]{0,63}$/i),
    }),
    response: BotSettings,
    summary: "Give a Bot permission to use one App Account. Keep its Policy.",
  }),
  updatePolicy: route({
    method: "PATCH",
    path: "/api/bots/:bot/policy",
    body: UpdatePolicyInput,
    response: BotSettings,
    summary: "Policy preset or single Action Class levels. `spend`/`destructive` can never be Allow (409).",
  }),
  setBotBrain: route({
    method: "PUT",
    path: "/api/bots/:bot/brain",
    body: SetBotBrainInput,
    response: BotSettings,
    summary:
      "Per-Bot Main/Background/Backup Model and Effort overrides (empty = global defaults). An absent Advanced Model does not change, `default` removes the own choice, and `null` means no Model.",
  }),
  suggestions: route({
    method: "GET",
    path: "/api/bots/:bot/suggestions",
    body: undefined,
    response: z.array(ComposerSuggestion),
    summary: "Composer suggestions: `?trigger=@` Apps, `?trigger=/` Skills, filtered by `q`.",
  }),
  listDesk: route({
    method: "GET",
    path: "/api/desk",
    body: undefined,
    response: DeskView,
    summary: "Desk: `Needs you` and `Done while you were away` (`?bot=&type=`).",
  }),
  dismissDeskItem: route({
    method: "POST",
    path: "/api/desk/:id/dismiss",
    body: undefined,
    response: Ok,
    summary: "`Got it`: hide one `Done while you were away` item (or a usage warning).",
  }),
  getDeskItem: route({
    method: "GET",
    path: "/api/desk/:id",
    body: undefined,
    response: DeskItem,
    summary: "One Desk item (deep link from a notification).",
  }),

  // ---- Memory (M2) ----
  memorySummary: route({
    method: "GET",
    path: "/api/bots/:bot/memory",
    body: undefined,
    response: MemorySummary,
    summary: "Bot Panel `What it knows`: counts, Dreaming setting, last Dreaming time.",
  }),
  getProfile: route({
    method: "GET",
    path: "/api/bots/:bot/memory/profile",
    body: undefined,
    response: z.array(ProfileEntry),
    summary: "Profile: facts the Bot always knows.",
  }),
  setProfileEntry: route({
    method: "PUT",
    path: "/api/bots/:bot/memory/profile",
    body: SetProfileEntryInput,
    response: z.array(ProfileEntry),
    summary: "Set or remove (`value: null`) one Profile fact. Logged in the Changelog.",
  }),
  listProposals: route({
    method: "GET",
    path: "/api/bots/:bot/memory/proposals",
    body: undefined,
    response: z.array(ProfileProposal),
    summary: "Profile Proposals from Dreaming (`?status=pending`).",
  }),
  resolveProposal: route({
    method: "POST",
    path: "/api/bots/:bot/memory/proposals/:id",
    body: ResolveProposalInput,
    response: ProfileProposal,
    summary: "Approve or deny a Profile Proposal. Deny blocks the same proposal for 30 days.",
  }),
  listLongTerm: route({
    method: "POST",
    path: "/api/bots/:bot/memory/search",
    body: LongTermQuery,
    response: z.array(LongTermMemoryEntry),
    summary: "List Long-term Memory. Use q to filter by text.",
  }),
  legacyListLongTerm: route({
    method: "GET",
    path: "/api/bots/:bot/memory/long-term",
    body: undefined,
    response: z.array(LongTermMemoryEntry),
    summary: "Remove on 1 July 2027. Long-term Memory, newest first (`?q=` filters by text).",
  }),
  addLongTerm: route({
    method: "POST",
    path: "/api/bots/:bot/memory/long-term",
    body: MemoryContentInput,
    response: LongTermMemoryEntry,
    summary: "Add one memory by hand.",
  }),
  updateLongTerm: route({
    method: "PATCH",
    path: "/api/bots/:bot/memory/long-term/:id",
    body: UpdateLongTermInput,
    response: LongTermMemoryEntry,
    summary: "Edit one memory (`content`) and/or share it with every Bot (`shared`, M5).",
  }),
  deleteLongTerm: route({
    method: "DELETE",
    path: "/api/bots/:bot/memory/long-term/:id",
    body: undefined,
    response: Ok,
    summary: "Forget one memory (undoable in the Changelog).",
  }),
  memoryChangelog: route({
    method: "GET",
    path: "/api/bots/:bot/memory/changelog",
    body: undefined,
    response: z.array(MemoryChangelogEntry),
    summary: "Memory Changelog, newest first (`?run=` one Dreaming Run, `?limit=`).",
  }),
  undoMemoryChange: route({
    method: "POST",
    path: "/api/bots/:bot/memory/changelog/:id/undo",
    body: undefined,
    response: MemoryChangelogEntry,
    summary: "One-click undo. Only the newest open change of a memory can be undone.",
  }),
  activityLog: route({
    method: "POST",
    path: "/api/bots/:bot/memory/activity",
    body: ActivityQuery,
    response: ActivityDayView,
    summary: "Read the Activity Log for one local day or search by text.",
  }),
  legacyActivityLog: route({
    method: "GET",
    path: "/api/bots/:bot/memory/activity",
    body: undefined,
    response: ActivityDayView,
    summary: "Remove on 1 July 2027. Activity Log of one local day (`?day=YYYY-MM-DD`) or a search (`?q=`).",
  }),
  exportMemory: route({
    method: "GET",
    path: "/api/bots/:bot/memory/export",
    body: undefined,
    response: MemoryExportFile,
    summary: "Export Profile, Activity Log, Long-term Memory, Changelog (`?format=markdown|json`).",
  }),
  dreamNow: route({
    method: "POST",
    path: "/api/bots/:bot/memory/dream",
    body: undefined,
    response: DreamNowResponse,
    summary: "Run Dreaming now (development and E2E only).",
  }),

  // ---- Routines, Runs, Missed Runs, Tasks (M2) ----
  listRoutines: route({
    method: "GET",
    path: "/api/routines",
    body: undefined,
    response: RoutinesView,
    summary:
      "Routines, Triggers, and the week agenda of all Bots (`?bot=&from=&to=`). Read-only: changes go through chat.",
  }),
  getRoutine: route({
    method: "GET",
    path: "/api/bots/:bot/routines/:id",
    body: undefined,
    response: RoutineDetail,
    summary: "One Routine with its recent Runs and Missed Runs.",
  }),
  reviewRoutine: route({
    method: "POST",
    path: "/api/bots/:bot/routines/:id",
    body: ReviewRoutineInput,
    response: RoutineDetail,
    summary: "Approve the prompt of a copied Routine. Keep the Routine paused.",
  }),
  runRoutineNow: route({
    method: "POST",
    path: "/api/bots/:bot/routines/:id/run",
    body: undefined,
    response: RunRoutineResponse,
    summary: "Start a Routine now (counts against the daily Run budget). `status` says if the Run started, or why not.",
  }),
  resolveMissedRun: route({
    method: "POST",
    path: "/api/bots/:bot/missed-runs/:id",
    body: MissedRunAction,
    response: MissedRun,
    summary: "Missed Run card: `run` (Run now) or `skip`.",
  }),
  listRuns: route({
    method: "GET",
    path: "/api/bots/:bot/runs",
    body: undefined,
    response: z.array(RunRecord),
    summary: "Run records, newest first (`?routine=&limit=`).",
  }),
  listTasks: route({
    method: "GET",
    path: "/api/tasks",
    body: undefined,
    response: z.array(TaskView),
    summary: "Task List and Kanban of all Bots (`?bot=&status=&label=`).",
  }),

  // ---- Kanban, Task detail, Leases (M7) ----
  createTask: route({
    method: "POST",
    path: "/api/tasks",
    body: NewTaskInput,
    response: TaskView,
    summary: "The User adds a Task for one Bot (`bot` slug). `201`.",
  }),
  getTask: route({
    method: "GET",
    path: "/api/tasks/:task",
    body: undefined,
    response: TaskView,
    summary: "One Task (Task detail).",
  }),
  updateTask: route({
    method: "PATCH",
    path: "/api/tasks/:task",
    body: UpdateTaskInput,
    response: TaskView,
    summary: "Title, notes, detail, link, labels, dependencies (and status, like `moveTask`).",
  }),
  moveTask: route({
    method: "POST",
    path: "/api/tasks/:task/move",
    body: MoveTaskInput,
    response: TaskView,
    summary: "Kanban drag. Moving to `todo` or `done` ends a Lease. `409` for a move the rules refuse.",
  }),
  releaseTask: route({
    method: "POST",
    path: "/api/tasks/:task/release",
    body: undefined,
    response: TaskView,
    summary: "End the Lease (the User takes the Task back). It returns to `todo`.",
  }),
  linkTaskThread: route({
    method: "PUT",
    path: "/api/tasks/:task/thread",
    body: LinkTaskThreadInput,
    response: TaskView,
    summary:
      "Link a Channel Thread (`threadId`), or open a new Thread about the Task (no `threadId`; a linked Task keeps its Thread).",
  }),
  unlinkTaskThread: route({
    method: "DELETE",
    path: "/api/tasks/:task/thread",
    body: undefined,
    response: TaskView,
    summary: "Remove the Thread link.",
  }),

  // ---- MCP Control Plane (M7) ----
  listAgents: route({
    method: "GET",
    path: "/api/control-plane/agents",
    body: undefined,
    response: z.array(ControlPlaneClient),
    summary: "Coding Agents that have access through the MCP Control Plane (OAuth consent).",
  }),
  revokeAgent: route({
    method: "DELETE",
    path: "/api/control-plane/agents/:clientId",
    body: undefined,
    response: Ok,
    summary: "Remove an agent: its consent and tokens are deleted. Its Leases end when they expire.",
  }),
  consentInfo: route({
    method: "GET",
    path: "/api/control-plane/consent",
    body: undefined,
    response: ConsentInfo,
    summary: "Consent screen data (`?client_id=&scope=`): agent name and plain scope lines.",
  }),
  decideConsent: route({
    method: "POST",
    path: "/api/control-plane/consent",
    body: ConsentDecision,
    response: ConsentResult,
    summary: "Allow or deny. Returns the URL to open next (the agent's redirect with a code or an error).",
  }),

  // ---- Email Surface (M8) ----
  getEmailSettings: route({
    method: "GET",
    path: "/api/email",
    body: undefined,
    response: EmailSettingsView,
    summary: "Settings > Email: Bot addresses, allowed senders, handle, daily send limit.",
  }),
  changeEmailConnection: route({
    method: "POST",
    path: "/api/email",
    body: ConnectEmail,
    response: EmailSettingsView,
    summary: "Connect Resend or check the domain.",
  }),
  updateEmailSettings: route({
    method: "PATCH",
    path: "/api/email",
    body: UpdateEmailSettingsInput,
    response: EmailSettingsView,
    summary: "Change the address handle or the extra allowed senders (the account email is always allowed).",
  }),

  // ---- Telegram Surface (M27-2) ----
  getTelegramSettings: route({
    method: "GET",
    path: "/api/telegram",
    body: undefined,
    response: TelegramSettingsView,
    summary: "Settings > Notifications > Telegram: connection state, linked account, answering Bot, and switches.",
  }),
  changeTelegramConnection: route({
    method: "POST",
    path: "/api/telegram",
    body: ConnectTelegramInput,
    response: TelegramActionResult,
    summary: "Connect a Telegram bot token, issue a new link code, or disconnect Telegram.",
  }),
  updateTelegramSettings: route({
    method: "PATCH",
    path: "/api/telegram",
    body: UpdateTelegramSettingsInput,
    response: TelegramSettingsView,
    summary: "Change the Bot that answers in Telegram or its Approval and finished-work switches.",
  }),

  // ---- Notifications (M2) ----
  getNotificationSettings: route({
    method: "GET",
    path: "/api/settings/notifications",
    body: undefined,
    response: NotificationSettings,
    summary: "Settings -> Notifications, with the quiet hours and `quietNow`.",
  }),
  updateNotificationSettings: route({
    method: "PUT",
    path: "/api/settings/notifications",
    body: UpdateNotificationSettingsInput,
    response: NotificationSettings,
    summary: "Change which notifications the User gets.",
  }),
  vapidKey: route({
    method: "GET",
    path: "/api/notifications/vapid-key",
    body: undefined,
    response: VapidKeyResponse,
    summary: "Web Push VAPID public key (`null` when push is not configured).",
  }),
  savePushSubscription: route({
    method: "POST",
    path: "/api/notifications/subscriptions",
    body: PushSubscriptionInput,
    response: DeviceSaved,
    summary: "Store this browser's Web Push subscription. It does not change the switch, unless `changed` is set.",
  }),
  removePushSubscription: route({
    method: "DELETE",
    path: "/api/notifications/subscriptions",
    body: RemovePushSubscriptionInput,
    response: Ok,
    summary: "Forget this browser's Web Push subscription.",
  }),
  registerDevice: route({
    method: "POST",
    path: "/api/notifications/devices",
    body: RegisterDeviceInput,
    response: DeviceSaved,
    summary: "Mobile: store the FCM device token. It does not change the switch, unless `changed` is set.",
  }),
  listNotificationDevices: route({
    method: "GET",
    path: "/api/notifications/devices",
    body: undefined,
    response: z.array(NotificationDevice),
    summary: "The devices that can get notifications, this one first. No push address and no token.",
  }),
  reportNotificationDevice: route({
    method: "PUT",
    path: "/api/notifications/devices/current",
    body: ReportDeviceInput,
    response: ReportDeviceResult,
    summary: "The state of this device: the switch of a Desktop, or a browser or a phone that blocks notifications.",
  }),
  switchNotificationDevice: route({
    method: "PUT",
    path: "/api/notifications/devices/:id",
    body: SwitchDeviceInput,
    response: Ok,
    summary: "Turn one device on or off. 404 when it left the list, 409 when it blocks notifications.",
  }),
  sendTestNotification: route({
    method: "POST",
    path: "/api/notifications/send-test",
    body: undefined,
    response: TestNotificationResult,
    summary:
      "One notification to each device that is on, also in the quiet hours. 409 with `Nothing`, 429 after 5 tests.",
  }),
  removeDevice: route({
    method: "DELETE",
    path: "/api/notifications/devices",
    body: RemoveDeviceInput,
    response: DeviceRemoved,
    summary: "Mobile: forget the FCM device token (sign-out).",
  }),
  getUsage: route({
    method: "GET",
    path: "/api/usage",
    body: undefined,
    response: UsageView,
    summary: "Usage (ADR 0009): Part 1 Runs per day and Bot and BYOK tokens, Part 2 Coding Agent limits (separate).",
  }),
  getOnboarding: route({
    method: "GET",
    path: "/api/onboarding",
    body: undefined,
    response: OnboardingState,
    summary: "Onboarding step (A2-A6 or done), chips, and the open request_secret card id.",
  }),
  applyOnboarding: route({
    method: "POST",
    path: "/api/onboarding",
    body: OnboardingAction,
    response: OnboardingState,
    summary: "Onboarding action: choose-model, connect-email-calendar, google-sign-in, skip.",
  }),
  listSecrets: route({
    method: "GET",
    path: "/api/vault/secrets",
    body: undefined,
    response: z.array(SecretMetadata),
    summary: "Vault Secret metadata (names and hints only, never values).",
  }),
  saveSecret: route({
    method: "POST",
    path: "/api/vault/secrets",
    body: SaveSecretInput,
    response: SecretMetadata,
    summary: "Write a Secret into built-in Vault (request_secret card). Value is write-only.",
  }),
  deleteSecret: route({
    method: "DELETE",
    path: "/api/vault/secrets/:id",
    body: undefined,
    response: Ok,
    summary: "Delete one Secret, also in Infisical. With `?keepValue=1`, remove only its row.",
  }),
  getSecretRequest: route({
    method: "GET",
    path: "/api/vault/requests/:id",
    body: undefined,
    response: SecretRequest,
    summary: "One masked request_secret card (no value).",
  }),
  createSecretRequest: route({
    method: "POST",
    path: "/api/vault/requests",
    body: CreateSecretRequestBody,
    response: SecretRequest,
    summary: "Open a host-plus-header bound request_secret card (Apps, MCP, tool Secrets).",
  }),
  cancelSecretRequest: route({
    method: "POST",
    path: "/api/vault/requests/:id/cancel",
    body: undefined,
    response: SecretRequest,
    summary: "Dismiss a request_secret card.",
  }),
  getVaultStatus: route({
    method: "GET",
    path: "/api/vault/status",
    body: undefined,
    response: VaultStatus,
    summary: "Default Vault backend and the Infisical connection (no secrets).",
  }),
  connectInfisical: route({
    method: "PUT",
    path: "/api/vault/infisical",
    body: InfisicalConfigInput,
    response: VaultStatus,
    summary: "Connect the User's Infisical (Universal Auth). The client secret is write-only.",
  }),
  disconnectInfisical: route({
    method: "DELETE",
    path: "/api/vault/infisical",
    body: undefined,
    response: VaultStatus,
    summary: "Disconnect Infisical and delete its sign-in data. Its Secrets stay as rows that are not available.",
  }),
  setVaultDefault: route({
    method: "PUT",
    path: "/api/vault/default",
    body: SetDefaultBackendInput,
    response: VaultStatus,
    summary: "Backend for new Secrets: `built-in` or `infisical`.",
  }),
  getModelSlots: route({
    method: "GET",
    path: "/api/settings/models",
    body: undefined,
    response: ModelSlots,
    summary: "Global Model Slots (Main, Background, Backup) with Effort.",
  }),
  setModelSlots: route({
    method: "PUT",
    path: "/api/settings/models",
    body: ModelSlots,
    response: ModelSlots,
    summary: "Replace global Model Slots. Main needs a saved Model BYOK Key for its vendor.",
  }),
  getModelCatalog: route({
    method: "GET",
    path: "/api/settings/models/catalog",
    body: undefined,
    response: ModelCatalog,
    summary: "The Model catalog that the server uses now: what each Model supports.",
  }),
  getModelFavorites: route({
    method: "GET",
    path: "/api/settings/models/favorites",
    body: undefined,
    response: ModelFavorites,
    summary: "The Models that the User marked with a star.",
  }),
  setModelFavorite: route({
    method: "PUT",
    path: "/api/settings/models/favorites",
    body: SetModelFavoriteInput,
    response: ModelFavorites,
    summary: "Add or remove one favorite Model. The answer has all favorites.",
  }),
  setPassword: route({
    method: "POST",
    path: "/api/settings/password",
    body: z.object({ newPassword: z.string().min(8).max(128) }),
    response: z.object({ ok: z.boolean() }),
    summary: "Add a password to a verified account. Needs a sign-in from the last day.",
  }),
  changePassword: route({
    method: "PATCH",
    path: "/api/settings/password",
    body: z.object({
      currentPassword: z.string().min(1).max(128),
      newPassword: z.string().min(8).max(128),
      /** Ends all other sessions of web, Desktop and mobile. */
      logOutOthers: z.boolean().default(true),
    }),
    response: z.object({ ok: z.boolean() }),
    summary: "Change the password. Needs a sign-in from the last day.",
  }),
  checkSignIn: route({
    method: "GET",
    path: "/api/settings/confirm",
    body: undefined,
    response: z.object({ ok: z.boolean() }),
    summary: "403 with the reason `confirm_sign_in` when a sensitive action needs `Confirm it's you` first.",
  }),
  confirmPassword: route({
    method: "POST",
    path: "/api/settings/confirm",
    body: z.object({ password: z.string().min(1).max(128) }),
    response: z.object({ ok: z.boolean() }),
    summary: "Confirm it's you with the password. It applies to this session only.",
  }),
  confirmProvider: route({
    method: "POST",
    path: "/api/settings/confirm/provider",
    body: z.object({
      provider: z.string().min(1).max(40),
      /** The page of Duck Bot that opens after the provider. It gets `confirmed` or `confirmFailed`. */
      returnTo: z.string().min(1).max(1000).startsWith("/"),
    }),
    response: z.object({ url: z.string() }),
    summary: "Confirm it's you with a linked method, in the browser. The answer is the address of the provider.",
  }),
  listSpeechVoices: route({
    method: "GET",
    path: "/api/settings/voices",
    body: undefined,
    response: z.array(SpeechVoice),
    summary: "The voices of one Speech Model (`?vendor=&model=`).",
  }),
  listPictureOptions: route({
    method: "GET",
    path: "/api/settings/picture-options",
    body: undefined,
    response: PictureOptions,
    summary: "The quality and the shapes of one Image Model (`?vendor=&model=`).",
  }),
  listVendors: route({
    method: "GET",
    path: "/api/settings/vendors",
    body: undefined,
    response: z.array(VendorEntry),
    summary: "Model vendors with key state (hint only) and the slots that use them.",
  }),
  addVendor: route({
    method: "POST",
    path: "/api/settings/vendors",
    body: AddVendorInput,
    response: z.array(VendorEntry),
    summary: "Add a Model vendor. Its BYOK Key goes through a request_secret card.",
  }),
  updateVendor: route({
    method: "PATCH",
    path: "/api/settings/vendors/:vendor",
    body: UpdateVendorInput,
    response: z.array(VendorEntry),
    summary: "Change a vendor's models or base URL.",
  }),
  removeVendor: route({
    method: "DELETE",
    path: "/api/settings/vendors/:vendor",
    body: undefined,
    response: z.array(VendorEntry),
    summary: "Remove a vendor and its BYOK Key (409 while a Model Slot uses it).",
  }),
  addCustomProvider: route({
    method: "POST",
    path: "/api/settings/custom-providers",
    body: AddCustomProviderInput,
    response: CustomProviderResult,
    summary: "Test an OpenAI-compatible server, then save it with its key. A failed test saves nothing.",
  }),
  changeCustomProvider: route({
    method: "PATCH",
    path: "/api/settings/custom-providers/:id",
    body: ChangeCustomProviderInput,
    response: CustomProviderResult,
    summary: "Change the name, the address, or the key. A different host needs a key.",
  }),
  cancelCustomProvider: route({
    method: "POST",
    path: "/api/settings/custom-providers/cancel",
    body: CancelCustomProviderInput,
    response: z.object({ cancelled: z.boolean() }),
    summary: "Stop a test. `cancelled: true`: it saved nothing.",
  }),
  listApps: route({
    method: "GET",
    path: "/api/apps",
    body: undefined,
    response: AppsResponse,
    summary:
      "The App catalog, and the connections through Composio. A server from `listMcpServers` with `app` is the MCP connection of an App.",
  }),
  refreshApps: route({
    method: "POST",
    path: "/api/apps/refresh",
    body: undefined,
    response: AppsResponse,
    summary: "Sync connections from Composio (call after the sign-in tab closes).",
  }),
  connectApp: route({
    method: "POST",
    path: "/api/apps/:toolkit/connect",
    body: ConnectAppInput.optional(),
    response: AppConnectLink,
    summary:
      "Composio sign-in link for one App (expires in 10 minutes). Open it in the system browser. `add`: another account, at most five for each App. `account`: a new sign-in to this one.",
  }),
  renameAppAccount: route({
    method: "PATCH",
    path: "/api/apps/:toolkit/accounts/:account",
    body: RenameAppAccountInput,
    response: AppsResponse,
    summary: "The name of one App Account. `null`: its address is the name again.",
  }),
  getAppAccountPauses: route({
    method: "GET",
    path: "/api/apps/:toolkit/accounts/:account/pauses",
    body: undefined,
    response: z.object({ pauses: z.array(AccountPause) }),
    summary: "The Routines and Triggers that pause when this account goes.",
  }),
  disconnectAppAccount: route({
    method: "POST",
    path: "/api/apps/:toolkit/accounts/:account/disconnect",
    body: DisconnectAppAccountInput,
    response: AppsResponse,
    summary:
      "Disconnect one App Account and pause what the User saw. `409`: something else needs the account now. Show the new list.",
  }),
  getApp: route({
    method: "GET",
    path: "/api/apps/:toolkit",
    body: undefined,
    response: AppDetails,
    summary: "What one App can do, by Action Class. It needs no Composio Key.",
  }),
  disconnectApp: route({
    method: "DELETE",
    path: "/api/apps/:toolkit",
    body: undefined,
    response: AppsResponse,
    summary: "Disconnect one App.",
  }),
  getAppsWebhook: route({
    method: "GET",
    path: "/api/apps/webhook",
    body: undefined,
    response: AppsWebhookResponse,
    summary: "Composio Trigger webhook URL of this User.",
  }),
  composioWebhook: route({
    method: "POST",
    path: "/api/webhooks/composio/:hookId",
    body: undefined,
    response: Ok,
    summary: "Composio Trigger webhook (server to server, signed). Not for Surfaces.",
  }),
  listMcpServers: route({
    method: "GET",
    path: "/api/mcp",
    body: undefined,
    response: z.array(McpServerInfo),
    summary: "Custom HTTPS MCP servers and their tools (with confirmed Action Classes).",
  }),
  addMcpServer: route({
    method: "POST",
    path: "/api/mcp",
    body: z.union([ConnectMcpAppInput, AddMcpServerInput]),
    response: z.union([McpServerInfo, McpSignIn, McpClientRequest]),
    summary:
      "Add a server, or connect an App of the catalog (`app`), and discover tools. Tools stay unusable until their class is confirmed. An App that uses a key needs `key`: it is tested first, and it replaces the key of a connected App. `add`: another account of the App, at most five. `server`: the account that gets the key. With `signIn`, a server that needs OAuth answers with its sign-in page and saves nothing. When the vendor needs a client ID from the User, the answer asks for it.",
  }),
  getMcpSignIn: route({
    method: "GET",
    path: "/api/mcp/sign-ins/:id",
    body: undefined,
    response: McpSignInStatus,
    summary: "State of a sign-in to an MCP server.",
  }),
  finishMcpSignIn: route({
    method: "POST",
    path: "/api/mcp/sign-ins",
    body: McpSignInCallback,
    response: McpSignInStatus,
    summary:
      "Desktop and mobile: the answer of `duckbot://mcp/callback`. Only the session that started it can finish it.",
  }),
  cancelMcpSignIn: route({
    method: "DELETE",
    path: "/api/mcp/sign-ins/:id",
    body: undefined,
    response: Ok,
    summary: "Stop a sign-in. No connection stays.",
  }),
  mcpCallback: route({
    method: "GET",
    path: "/api/mcp/callback",
    body: undefined,
    response: z.unknown(),
    summary: "The authorization server of an MCP server returns here. It redirects to a page. Not for Surfaces.",
  }),
  mcpClientMetadata: route({
    method: "GET",
    path: "/api/mcp/client-metadata",
    body: undefined,
    response: z.looseObject({ client_id: z.url(), redirect_uris: z.array(z.url()) }),
    summary: "The OAuth client of Duck Bot (Client ID Metadata Document). Public. Not for Surfaces.",
  }),
  confirmMcpTools: route({
    method: "PUT",
    path: "/api/mcp/:id/tools",
    body: ConfirmMcpToolsInput,
    response: McpServerInfo,
    summary:
      "Confirm (or clear) the Action Class of each tool. 409 when a tool changed after the User saw its `version`.",
  }),
  refreshMcpServer: route({
    method: "POST",
    path: "/api/mcp/:id/refresh",
    body: undefined,
    response: McpServerInfo,
    summary: "Discover tools again. A tool that changed needs a new confirmation.",
  }),
  signInMcpServer: route({
    method: "POST",
    path: "/api/mcp/:id/sign-in",
    body: McpSignInAgainInput,
    response: z.union([McpSignIn, McpClientRequest]),
    summary:
      "Sign in again to a server that uses OAuth, or change its client ID. Until the sign-in ends, the server stays as it is.",
  }),
  removeMcpServer: route({
    method: "DELETE",
    path: "/api/mcp/:id",
    body: undefined,
    response: Ok,
    summary: "Remove a custom MCP server. Duck Bot also revokes its sign-in when the vendor supports it.",
  }),
  listSkills: route({
    method: "GET",
    path: "/api/skills",
    body: undefined,
    response: z.array(Skill),
    summary: "Installed Skills (pinned commit SHA).",
  }),
  listSkillUpdates: route({
    method: "GET",
    path: "/api/skill-updates",
    body: undefined,
    response: z.array(SkillUpdate),
    summary: "`updates` of `/api/skill-checks`, for installed apps from before it.",
  }),
  checkSkills: route({
    method: "GET",
    path: "/api/skill-checks",
    body: undefined,
    response: SkillChecks,
    summary:
      "Newer versions of installed Skills, and Skills whose source is not on GitHub. GitHub gets at most one check for each Skill in 6 hours.",
  }),
  readSkillFile: route({
    method: "GET",
    path: "/api/skills/:slug/file",
    body: undefined,
    response: SkillFileText,
    summary: "One file of an installed Skill as plain text (`?path=`, at most 64,000 characters).",
  }),
  listRepositorySkills: route({
    method: "POST",
    path: "/api/skill-checks",
    body: SkillReviewInput,
    response: SkillRepository,
    summary: "List each Skill folder in a GitHub repository at one commit.",
  }),
  reviewSkill: route({
    method: "POST",
    path: "/api/skills/review",
    body: SkillReviewRequest,
    response: SkillReview,
    summary: "Review all files from a Bot, upload, GitHub or skills.sh for one hour.",
  }),
  installSkill: route({
    method: "POST",
    path: "/api/skills",
    body: InstallSkillInput,
    response: Skill,
    summary:
      "Install exactly the reviewed files (R2) at the pinned SHA. A different source needs `confirmSourceChange`.",
  }),
  reviewSkillUpdate: route({
    method: "POST",
    path: "/api/skills/:slug/review-update",
    body: undefined,
    response: SkillReview,
    summary: "Review the newest commit of the same branch or tag of an installed Skill before updating it.",
  }),
  removeSkill: route({
    method: "DELETE",
    path: "/api/skills/:slug",
    body: undefined,
    response: Ok,
    summary: "Remove a Skill and its files.",
  }),
  ownerStatus: route({
    method: "GET",
    path: "/api/setup",
    body: undefined,
    response: z.object({ registered: z.boolean() }),
    summary: "Check if the server already has an owner.",
  }),
  setupOwner: route({
    method: "POST",
    path: "/api/setup",
    body: z.strictObject({
      code: z.string().trim().min(1).max(128),
      password: z.string().min(8).max(128),
      email: z.string().trim().toLowerCase().max(254).pipe(z.email()).optional(),
      timezone: z.string().max(128).optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    summary: "Use a terminal code to create the owner or reset the password.",
  }),
  getPasswordReset: route({
    method: "GET",
    path: "/api/password-reset",
    body: undefined,
    response: z.object({ available: z.boolean(), owner: z.boolean().optional() }),
    summary: "Can this server send a reset link by email? No session.",
  }),
  requestPasswordReset: route({
    method: "POST",
    path: "/api/password-reset",
    body: z.object({
      email: z
        .string()
        .trim()
        .toLowerCase()
        .max(254)
        .pipe(z.email({ message: "Enter a valid email." })),
    }),
    response: z.object({ ok: z.boolean() }),
    summary: "Send a reset link. The answer is the same for an email without an account. No session.",
  }),
  checkPasswordReset: route({
    method: "POST",
    path: "/api/password-reset/check",
    body: z.object({ token: z.string().min(1).max(256) }),
    response: z.object({ ok: z.boolean() }),
    summary: "410 `expired_code` when a reset link is used or old. It does not use the link. No session.",
  }),
  listDevices: route({
    method: "GET",
    path: "/api/devices",
    body: undefined,
    response: z.array(LoggedInDevice),
    summary: "The devices that are logged in, this one first. No session token.",
  }),
  logOutDevice: route({
    method: "DELETE",
    path: "/api/devices/:id",
    body: undefined,
    response: Ok,
    summary: "Log out one other device. Needs a sign-in from the last day.",
  }),
  logOutOtherDevices: route({
    method: "DELETE",
    path: "/api/devices",
    body: undefined,
    response: Ok,
    summary: "Log out all other devices. Needs a sign-in from the last day.",
  }),
  nameDevice: route({
    method: "PUT",
    path: "/api/devices/current",
    body: NameDeviceInput,
    response: Ok,
    summary: "Desktop and mobile: the app and the name of this device, after each start.",
  }),
  resetPassword: route({
    method: "PUT",
    path: "/api/password-reset",
    body: z.object({ token: z.string().min(1).max(256), newPassword: z.string().min(8).max(128) }),
    response: z.object({ ok: z.boolean() }),
    summary:
      "Save a new password with a reset link, and end all sessions of the User. 410 when the link is used or old.",
  }),
  desktopAuthProviders: route({
    method: "GET",
    path: "/api/auth/desktop/providers",
    body: undefined,
    response: z.array(z.enum(["google", "github"])),
    summary: "List the sign-in providers that Desktop can use.",
  }),
  desktopExchange: route({
    method: "POST",
    path: "/api/auth/desktop/exchange",
    body: DesktopExchangeInput,
    response: DesktopExchangeResponse,
    summary: "Desktop/mobile OAuth: exchange the single-use code for a session (`set-auth-token`).",
  }),

  // ---- M3: Desktop Pairing, relay, Computer, Coding Agent Runs (bridge-protocol.md section 9)
  listDesktops: route({
    method: "GET",
    path: "/api/desktops",
    body: undefined,
    response: z.object({ desktops: z.array(DesktopView) }),
    summary: "Paired Desktops with presence, detected Coding Agents, and read-only allowed folders.",
  }),
  autoPairDesktop: route({
    method: "POST",
    path: "/api/desktops",
    body: PairingStartRequest,
    response: AutoPairResponse,
    summary: "Automatic Pairing from a signed-in Desktop (bearer). Same key = same desktopId.",
  }),
  startDesktopPairing: route({
    method: "POST",
    path: "/api/desktops/pairing",
    body: PairingStartRequest,
    response: PairingStartResponse,
    summary: "Daemon starts code Pairing (no auth). The code expires after 10 minutes.",
  }),
  pollDesktopPairing: route({
    method: "GET",
    path: "/api/desktops/pairing/:pairingId",
    body: undefined,
    response: PairingPollResponse,
    summary: "Daemon polls code Pairing (no auth): pending, paired, or expired.",
  }),
  confirmDesktopPairing: route({
    method: "POST",
    path: "/api/desktops/pairing/confirm",
    body: ConfirmPairingInput,
    response: z.object({ desktop: DesktopView }),
    summary: "Web confirms the code the Desktop shows. Errors: invalid_code, expired_code, rate_limited.",
  }),
  getDesktop: route({
    method: "GET",
    path: "/api/desktops/:desktopId",
    body: undefined,
    response: DesktopView,
    summary: "One paired Desktop.",
  }),
  detectDesktopAgents: route({
    method: "POST",
    path: "/api/desktops/:desktopId/detect",
    body: undefined,
    response: DesktopView,
    summary: "Run `agents.detect` on the Desktop now (install and sign-in state only, never tokens).",
  }),
  desktopFolder: route({
    method: "PATCH",
    path: "/api/desktops/:desktopId",
    body: DesktopFolderAction,
    response: Ok,
    summary: "Change folder access on a paired Desktop.",
  }),
  revokeDesktop: route({
    method: "DELETE",
    path: "/api/desktops/:desktopId",
    body: undefined,
    response: Ok,
    summary: "Unpair. The relay sends `revoked` and closes with 4403; active Runs end.",
  }),
  getComputers: route({
    method: "GET",
    path: "/api/computers",
    body: undefined,
    response: ComputersView,
    summary: "Desktops and the Computer (Instabox, BYOK) in one view (Settings > Computers).",
  }),
  editComputer: route({
    method: "PATCH",
    path: "/api/computers",
    body: EditComputer,
    response: Ok,
    summary: "Save the name and color of a Desktop or Computer.",
  }),
  screen: route({
    method: "PUT",
    path: "/api/computers",
    body: ScreenRequest,
    response: ScreenReply,
    summary: "Open, refresh or disconnect a View only session.",
  }),
  computerAction: route({
    method: "POST",
    path: "/api/computers",
    body: ComputerAction,
    response: ComputerView,
    summary: "Create, wake, pause, or detect Coding Agents on the Computer.",
  }),
  listCodingRuns: route({
    method: "GET",
    path: "/api/bots/:bot/coding-runs",
    body: undefined,
    response: z.object({ runs: z.array(CodingRun) }),
    summary:
      "Coding Agent, terminal, and Skill script Runs of a Bot, newest first. Filter by computerId before the limit.",
  }),
  startCodingRun: route({
    method: "POST",
    path: "/api/bots/:bot/coding-runs",
    body: StartCodingRunInput,
    response: CodingRun,
    summary: "Start a Coding Agent Run on a Desktop or the Computer (isolated worktree, own branch).",
  }),
  getCodingRun: route({
    method: "GET",
    path: "/api/bots/:bot/coding-runs/:id",
    body: undefined,
    response: CodingRunDetail,
    summary: "One Run with its stored (redacted) output.",
  }),
  stopCodingRun: route({
    method: "POST",
    path: "/api/bots/:bot/coding-runs/:id/stop",
    body: undefined,
    response: z.object({ stopped: z.boolean() }),
    summary: "Stop one Run (within 5 seconds).",
  }),
  sendCodingInput: route({
    method: "POST",
    path: "/api/bots/:bot/coding-runs/:id/input",
    body: z.object({ text: z.string().min(1).max(20_000) }),
    response: Ok,
    summary: "Send a follow-up message to an interactive Desktop Run.",
  }),

  // ---- M5 Multi-Bot ----
  createBot: route({
    method: "POST",
    path: "/api/bots",
    body: NewBotInput,
    response: Bot,
    summary: "New specialist Bot (own Brain, Policy, Skills, Routines, Memory). Starts read-only.",
  }),
  updateBot: route({
    method: "PATCH",
    path: "/api/bots/:bot",
    body: UpdateBotInput,
    response: Bot,
    summary: "Bot Panel Profile: name, description, instructions, duckvatar character.",
  }),
  exportBot: route({
    method: "GET",
    path: "/api/bots/:bot/export",
    body: undefined,
    response: MemoryExportFile,
    summary: "`Download first`: the chats and the Memory of one Bot in one Markdown file, without Secret values.",
  }),
  deleteBot: route({
    method: "DELETE",
    path: "/api/bots/:bot",
    body: undefined,
    response: BotDeletion,
    summary:
      "Delete a specialist Bot and all its private data. `deleting` (202): a step failed and the server tries it again; the same request reports the state. With `?id=`, the Bot must also have this ID. The Chief of Staff cannot be deleted (409).",
  }),
  pauseBot: route({
    method: "POST",
    path: "/api/bots/:bot/pause",
    body: PauseBotInput,
    response: Bot.extend({ computersNotAnswered: z.array(z.string()).optional() }),
    summary:
      "`Pause this Bot` (`paused: true`) or resume it. Running work stops now. `computersNotAnswered`: a Run there can still be active.",
  }),
  listDelegations: route({
    method: "GET",
    path: "/api/bots/:bot/delegations",
    body: undefined,
    response: z.array(Delegation),
    summary: "Handoffs this Bot started (`delegate_task`, `message_bot`), newest first.",
  }),
  delegationAction: route({
    method: "POST",
    path: "/api/bots/:bot/delegations/:id",
    body: DelegationAction,
    response: DelegationActionResponse,
    summary: "Handoff `Pause` or `Reassign` (to another Bot slug).",
  }),

  // ---- M20 Conversation list ----
  listConversations: route({
    method: "GET",
    path: "/api/conversations",
    body: undefined,
    response: z.array(ConversationSummary),
    summary: "Last message, unread count, and open Approval of each Bot, Group, and Channel of the session User.",
  }),
  readConversation: route({
    method: "POST",
    path: "/api/conversations/:kind/:id/read",
    body: MarkReadInput,
    response: ConversationSummary,
    summary: "The User sees the messages up to `upTo`. The read position never moves back.",
  }),

  // ---- M6 Groups ----
  listGroups: route({
    method: "GET",
    path: "/api/groups",
    body: undefined,
    response: z.array(GroupView),
    summary: "Groups of the session User (archived included, `archived: true`).",
  }),
  createGroup: route({
    method: "POST",
    path: "/api/groups",
    body: CreateGroupInput,
    response: GroupView,
    summary: "New Group: the User and two or more Bots. Each Bot introduces itself (I10).",
  }),
  getGroup: route({
    method: "GET",
    path: "/api/groups/:group",
    body: undefined,
    response: GroupView,
    summary: "One Group by id.",
  }),
  updateGroup: route({
    method: "PATCH",
    path: "/api/groups/:group",
    body: UpdateGroupInput,
    response: GroupView,
    summary: "Rename, members, lead, Responder Mode, Round Limit, archive.",
  }),
  deleteGroup: route({
    method: "DELETE",
    path: "/api/groups/:group",
    body: undefined,
    response: Ok,
    summary: "Delete a Group and its messages.",
  }),
  groupState: route({
    method: "GET",
    path: "/api/groups/:group/state",
    body: undefined,
    response: GroupState.partial({ group: true }),
    summary: "Messages, Round count, Round Limit card state, and Bots working now.",
  }),
  postGroupMessage: route({
    method: "POST",
    path: "/api/groups/:group/messages",
    body: PostGroupMessageInput,
    response: Ok,
    summary:
      "User message, with up to four files of this Group. The Responder Mode picks who replies; replies arrive over the socket.",
  }),
  setGroupReaction: route({
    method: "PUT",
    path: "/api/groups/:group/messages/:id/reaction",
    body: SetReactionInput,
    response: SurfaceMessageReactions,
    summary: "The one Reaction of the User on a message of a Group. `null` removes it. It wakes no Bot.",
  }),
  continueGroup: route({
    method: "POST",
    path: "/api/groups/:group/continue",
    body: ContinueRoundsInput,
    response: Ok,
    summary: "Round Limit card `Continue 3 rounds`.",
  }),
  summarizeGroup: route({
    method: "POST",
    path: "/api/groups/:group/summary",
    body: undefined,
    response: Ok,
    summary: "Round Limit card `Request summary` (one lead reply).",
  }),
  groupWsTicket: route({
    method: "POST",
    path: "/api/groups/:group/ws-ticket",
    body: undefined,
    response: WsTicketResponse,
    summary: "Single-use ticket for the Group socket (bearer clients).",
  }),

  uploadGroupFile: route({
    method: "POST",
    path: "/api/groups/:group/attachments",
    body: UploadChatFile,
    response: ChatFile,
    summary: "Upload a file for a Group. The files of a Group belong to it, not to one Bot.",
  }),
  groupFile: route({
    method: "GET",
    path: "/api/groups/:group/attachments",
    body: undefined,
    response: z.instanceof(Blob),
    summary: "The bytes of one file (`?id=`), not JSON. Use `ApiClient.chatFile`.",
  }),
  removeGroupFile: route({
    method: "DELETE",
    path: "/api/groups/:group/attachments",
    body: ChatFile.pick({ id: true }),
    response: Ok,
    summary: "Remove a file from a draft in a Group.",
  }),

  // ---- M6 Channels ----
  listChannels: route({
    method: "GET",
    path: "/api/channels",
    body: undefined,
    response: z.array(ChannelView),
    summary: "Channels of the session User (archived included).",
  }),
  createChannel: route({
    method: "POST",
    path: "/api/channels",
    body: CreateChannelInput,
    response: ChannelView,
    summary: "New Channel (`#slug` from the name) with a welcome Thread (I11).",
  }),
  getChannel: route({
    method: "GET",
    path: "/api/channels/:channel",
    body: undefined,
    response: ChannelView,
    summary: "One Channel by slug.",
  }),
  updateChannel: route({
    method: "PATCH",
    path: "/api/channels/:channel",
    body: UpdateChannelInput,
    response: ChannelView,
    summary: "Rename, description, members, archive. The slug does not change.",
  }),
  deleteChannel: route({
    method: "DELETE",
    path: "/api/channels/:channel",
    body: undefined,
    response: Ok,
    summary: "Delete a Channel and its Threads.",
  }),
  channelState: route({
    method: "GET",
    path: "/api/channels/:channel/state",
    body: undefined,
    response: ChannelState.partial({ channel: true }),
    summary: "Channel view: each Thread's opening message and Reply Summary, Bots working now.",
  }),
  postThread: route({
    method: "POST",
    path: "/api/channels/:channel/threads",
    body: PostThreadInput,
    response: PostThreadResponse,
    summary: "New Thread (Markdown, `key=value` labels, attachments). Fires the `new-thread` Channel Trigger.",
  }),
  getThread: route({
    method: "GET",
    path: "/api/channels/:channel/threads/:thread",
    body: undefined,
    response: ThreadDetail,
    summary: "One Thread with its replies (Thread Panel).",
  }),
  postReply: route({
    method: "POST",
    path: "/api/channels/:channel/threads/:thread/replies",
    body: PostReplyInput,
    response: Ok,
    summary: "User reply in a Thread (Thread Panel `Reply`).",
  }),
  setChannelReaction: route({
    method: "PUT",
    path: "/api/channels/:channel/messages/:id/reaction",
    body: SetReactionInput,
    response: SurfaceMessageReactions,
    summary: "The one Reaction of the User on a message of a Channel. `null` removes it. It wakes no Bot.",
  }),
  uploadChannelFile: route({
    method: "POST",
    path: "/api/channels/:channel/attachments",
    body: UploadChatFile,
    response: ChatFile,
    summary: "Upload a file for a new Thread or a reply of a Channel.",
  }),
  channelFile: route({
    method: "GET",
    path: "/api/channels/:channel/attachments",
    body: undefined,
    response: z.instanceof(Blob),
    summary: "The bytes of one file (`?id=`), not JSON. Use `ApiClient.chatFile`.",
  }),
  removeChannelFile: route({
    method: "DELETE",
    path: "/api/channels/:channel/attachments",
    body: ChatFile.pick({ id: true }),
    response: Ok,
    summary: "Remove a file from a draft in a Channel.",
  }),
  setThreadLabels: route({
    method: "PUT",
    path: "/api/channels/:channel/threads/:thread/labels",
    body: SetLabelsInput,
    response: Ok,
    summary: "Replace the Thread labels. Fires the `label-change` Channel Trigger.",
  }),
  continueThread: route({
    method: "POST",
    path: "/api/channels/:channel/threads/:thread/continue",
    body: ContinueRoundsInput,
    response: Ok,
    summary: "Thread Round Limit: let the Bots continue.",
  }),
  setChannelSubscriptions: route({
    method: "PUT",
    path: "/api/channels/:channel/members/:member/subscriptions",
    body: SetSubscriptionsInput,
    response: ChannelView,
    summary: "Channel Triggers that wake one member Bot (`new-thread`, `label-change`, `task-ready`).",
  }),
  channelWsTicket: route({
    method: "POST",
    path: "/api/channels/:channel/ws-ticket",
    body: undefined,
    response: WsTicketResponse,
    summary: "Single-use ticket for the Channel socket (bearer clients).",
  }),

  // ---- M6 Reports ----
  listReports: route({
    method: "GET",
    path: "/api/reports",
    body: undefined,
    response: z.array(Report),
    summary: "Read-only reports the Bots published (`url` is null once revoked).",
  }),
  getReport: route({
    method: "GET",
    path: "/api/reports/:id",
    body: undefined,
    response: Report,
    summary: "One report of the User. 404 for an unknown report and for the report of another User.",
  }),
  revokeReport: route({
    method: "DELETE",
    path: "/api/reports/:id",
    body: undefined,
    response: Report,
    summary: "Revoke a report link: the R2 page is deleted and the link answers 404.",
  }),
} as const;

export type ApiRoutes = typeof API;
export type RouteName = keyof ApiRoutes;
export type RouteResponse<N extends RouteName> = z.infer<ApiRoutes[N]["response"]>;
export type RouteBody<N extends RouteName> = ApiRoutes[N]["body"] extends z.ZodType
  ? z.input<ApiRoutes[N]["body"]>
  : undefined;

/** Fill `:params` in a path template. Values are URI-encoded. */
export function buildPath(template: string, params: Record<string, string> = {}): string {
  return template.replace(/:([a-zA-Z]+)/g, (_, key: string) => {
    const value = params[key];
    if (value === undefined) throw new Error(`Missing path parameter :${key}`);
    return encodeURIComponent(value);
  });
}

/** WebSocket path of a Bot's chat (see ./ws.ts for frames). */
export const CHAT_SOCKET_PATH = "/api/bots/:bot/ws";
/** M6 sockets: server-to-client `duckbot.group-updated` / `duckbot.channel-updated` only. */
export const GROUP_SOCKET_PATH = "/api/groups/:group/ws";
export const CHANNEL_SOCKET_PATH = "/api/channels/:channel/ws";
/** M6 public read-only report page (no auth; revocable). */
export const REPORT_PAGE_PATH = "/api/r/:token";

/** Better Auth endpoints the clients call (mounted at `/api/auth/*`). */
export const AUTH_PATHS = {
  unlinkAccount: "/api/auth/unlink-account",
  accountInfo: "/api/auth/account-info",
  listAccounts: "/api/auth/list-accounts",
  linkSocial: "/api/auth/link-social",
  signUpEmail: "/api/auth/sign-up/email",
  signInEmail: "/api/auth/sign-in/email",
  signInSocial: "/api/auth/sign-in/social",
  signOut: "/api/auth/sign-out",
  getSession: "/api/auth/get-session",
  /** Desktop/mobile OAuth in the system browser: `?provider=google|github&state=`. Ends at `duckbot://auth/callback?code&state`. */
  desktopStart: "/api/auth/desktop/start",
} as const;

/**
 * MCP Control Plane (M7). The MCP server endpoint (Streamable HTTP, OAuth 2.1 bearer) and the
 * consent page the authorization server opens. Discovery: `/.well-known/oauth-protected-resource/mcp`
 * and `/.well-known/oauth-authorization-server/api/auth`.
 */
export const CONTROL_PLANE_PATH = "/mcp";
export const CONSENT_PAGE_PATH = "/oauth/consent";

/** Deep link that receives the single-use desktop sign-in code (never a token). */
export const DESKTOP_CALLBACK_URL = "duckbot://auth/callback";

/** Sign-in to an MCP server (M34). The authorization server returns to this route in the browser. */
export const MCP_CALLBACK_PATH = API.mcpCallback.path;
/** The OAuth client of Duck Bot (Client ID Metadata Document). Its address is the client ID. */
export const MCP_CLIENT_METADATA_PATH = API.mcpClientMetadata.path;
/** Page in the browser after the sign-in: it opens the app, or it says that the sign-in did not finish. */
export const MCP_RETURN_PATH = "/mcp/signed-in";
/** Deep link that gives the answer to the app. The code in it needs the PKCE verifier and the session of the app. */
export const MCP_APP_CALLBACK_URL = "duckbot://mcp/callback";

/** The answer as a query, without empty fields. `parseMcpAppCallback` reads it. */
export function mcpCallbackQuery({ state, code, iss, error }: McpSignInCallback): string {
  const fields = Object.entries({ state, code, iss, error }).filter((f): f is [string, string] => f[1] !== undefined);
  return new URLSearchParams(fields).toString();
}

/** Read `duckbot://mcp/callback?state=…`. `null` for any other link. */
export function parseMcpAppCallback(link: string): McpSignInCallback | null {
  const query = link.startsWith(`${MCP_APP_CALLBACK_URL}?`) ? link.slice(MCP_APP_CALLBACK_URL.length + 1) : null;
  if (query === null) return null;
  const parsed = McpSignInCallback.safeParse(Object.fromEntries(new URLSearchParams(query)));
  return parsed.success ? parsed.data : null;
}

/** Header that Better Auth's `bearer()` plugin uses to return the session token. */
export const AUTH_TOKEN_HEADER = "set-auth-token";
