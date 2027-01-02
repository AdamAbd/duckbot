// Server-only. Import from apps/web Worker code, never from Surfaces (see the dependency rule).
export { registerAccountAccess, type AccountAccess, type AccountDates } from "./account/account-deletion";
export { BotAgent, type SpokenReply } from "./bot/bot-agent";
export { AppsNotConfiguredError, HubConflictError, ModelKeyMissingError, UserHub } from "./hub/user-hub";
export { ChannelDO } from "./channels/channel-do";
export { ChannelEngine, type ChannelPorts } from "./channels/channel-engine";
export { GroupDO } from "./groups/group-do";
export { GroupEngine, type GroupPorts } from "./groups/group-engine";
export { Delegations, isTraceRun, type PeerBot } from "./team/delegation";
export { hashReportToken, newReportToken, renderReportHtml, REPORT_PATH, reportR2Key } from "./team/report";
export type { StartSurfaceRunInput, StartSurfaceRunResult, SurfaceRunEvent } from "./team/surface";
export { teamTools, type TeamPort } from "./team/tools";
export { TaskBoard, type BoardBot, type BoardQuery, type TaskBoardPorts, type TaskOwner } from "./tasks/task-board";
export type { TaskChange } from "./tasks/task-store";
export { DesktopRelay } from "./relay/desktop-relay";
export {
  base64UrlToBytes,
  bytesToBase64Url,
  newDesktopId,
  RelayCore,
  verifyEd25519,
  type RelayPorts,
  type RelayResult,
  type RelayRunEvent,
  type RelaySocket,
} from "./relay/relay-core";
export {
  CODING_EVENTS,
  CodingRunManager,
  insideAllowedFolder,
  type CodingDeps,
  type RelayPort,
} from "./coding/manager";
export { codingTools } from "./coding/tools";
export { ExecutorError, type CodingExecutor, type ExecutorSink } from "./coding/executors";
export { readModelCatalog } from "./turn/remote-catalog";
export { readVendorPolicy, vendorBlocked, vendorGate } from "./coding/vendor-gate";
export { detectScript, parseDetect, parseVendorLine, vendorCommand } from "./coding/vendors";
export { ComputerExecutor, safeComputerDir } from "./computer/computer-executor";
export { assertAgentUnused, setAgentEnabled, setAgentAdded, visibleAgents } from "./computer/agent-place";
export { savedComputers, freeColor, editComputer, saveReportedDevice } from "./computer/computer-color";
export { ComputerService } from "./computer/computer-service";
export { computerStatusOf, InstaboxClient, InstaboxError, isKeyRejected } from "./computer/instabox";
export type { HarnessEnv } from "./env";
export { codedError, RPC_ERROR, type RpcErrorCode } from "./hub/errors";
export { deleteStoredFiles } from "./surfaces/stored-files";
export { failEvent } from "./observability/events";
export { errorFields, logEvent, redactSecrets, scrubFields } from "./observability/log";
export { ApprovalNotFoundError, ApprovalStateError, ApprovalStore, hashInput } from "./permissions/approval-store";
export { buildGatedTools, toolLevel } from "./permissions/policy-gate";
export { SecretLedger, toolOutputText } from "./permissions/redaction";
export { DEV_VAULT_MASTER_KEY, openSecret, resolveMasterKey, sealSecret, secretAad } from "./permissions/vault-crypto";
export {
  ComposioClient,
  ComposioError,
  signWebhook,
  verifyComposioWebhook,
  WebhookVerificationError,
} from "./apps/composio";
export { InfisicalClient, InfisicalError } from "./vault/infisical";
export { McpClient, McpError } from "./mcp/client";
export { mcpClientMetadata } from "./mcp/oauth";
export type { McpSignInStart, SavedDevice } from "./hub/user-hub";
export { reviewUpload } from "./skills/upload";
export {
  buildSkillReview,
  listRepositorySkills,
  readNewerSkill,
  skillFileChanges,
  skillFileText,
  toBase64,
  skillInvocation,
  SkillSourceError,
  SkillSourceMissingError,
  skillR2Prefix,
  type SkillReviewPayload,
} from "./skills/github";
export { parseClientFrame, SESSION_HEADER, SYNC_EVENTS, SYNC_FRAME_TYPE } from "./surfaces/ws-hub";
export * from "./surfaces/email";
export * from "./surfaces/telegram";
export {
  messagingTool,
  receiveMessage,
  deliverMessage,
  TemporaryRefusal,
  type MessagingAdapter,
} from "./surfaces/messaging";
export {
  collectTools,
  registerToolProvider,
  unregisterToolProvider,
  type HarnessTool,
  type ToolProvider,
  type ToolRuntime,
} from "./tools";
export {
  ECHO_MODEL_ID,
  echoDreamPlan,
  echoGroupRouting,
  echoModel,
  echoModelEnabled,
  echoResponse,
} from "./turn/echo-model";
export { gatewayHosts, ModelRoutingError, resolveModelEndpoint } from "./turn/model-router";
export {
  chiefOfStaffSystemPrompt,
  isFailoverError,
  runTurn,
  toModelMessages,
  type TurnContext,
  type TurnDeps,
  type TurnModel,
} from "./turn/run-turn";
export {
  executorAvailable,
  registerExecutorProbe,
  registerProactivityHooks,
  type ExecutorProbe,
  type BackgroundRunRequest,
  type BackgroundRunResult,
  type BotHandle,
  type ProactivityHooks,
} from "./seams";
export * from "./memory";
export * from "./proactivity";
export { TaskStore } from "./tasks/task-store";
export {
  DEV_VAPID_KEYS,
  encryptPayload,
  resolveVapidKeys,
  sendWebPush,
  vapidAuthorization,
  type VapidKeys,
} from "./notifications/web-push";
export { skillStopReason } from "./skills/stop";

export type { BackupObject, Lease as BackupLease } from "./account/backup";
