import { EmailStore } from "../surfaces/email/store";
import { receiveResend, type ResendEvent } from "../surfaces/email/receive-resend";
import {
  chatFileKey,
  type ConnectEmail,
  type ConnectTelegramInput,
  type TelegramActionResult,
  type TelegramSettingsView,
  type UpdateTelegramSettingsInput,
} from "@duckbot/domain";
import { ResendConnection, type StoredEmail } from "../surfaces/email/connection";
import { TelegramConnection, TelegramFailure, type StoredTelegram } from "../surfaces/telegram";
import { fakeResend } from "../surfaces/email/fake-resend";
import { ResendFailure } from "../surfaces/email/resend";
import { EmailSendError, type OutboundEmail } from "../surfaces/email/sender";
import { TemporaryRefusal } from "../surfaces/messaging";
import { backupPage, gateBackup, pause, resume, type Lease } from "../account/backup";
import { BackgroundRetry } from "../background-retry";
import type { TriggerRoute } from "../proactivity/engine";
import { agentStub } from "../rpc";
import { failEvent, guardEvents } from "../observability/events";
import { measureService } from "../observability/health";
import { blocksComputerRun, screenStep, type ScreenState } from "../computer/screen";
import { createHash } from "node:crypto";
import {
  DAY_MS,
  INSTABOX_DEFAULT_API,
  instaboxSecret,
  type CodingAgent,
  HOUR_MS,
  AddMcpServerInput,
  ConnectMcpAppInput,
  canonicalJson,
  canonicalModelId,
  ChangeCustomProviderInput,
  CustomModelId,
  customModel,
  customModelRef,
  CustomProviderId,
  type CustomProviderResult,
  Effort,
  MAX_CUSTOM_PROVIDERS,
  MAX_VENDOR_MODELS,
  providerOf,
  publicHttpsAddress,
  AddCustomProviderInput,
  addressHost,
  AddVendorInput,
  APP_LINK_TTL_MS,
  COMPOSIO_KEY_NAME,
  COMPOSIO_WEBHOOK_SECRET_NAME,
  ComposioTriggerEvent,
  ConfirmMcpToolsInput,
  CreateSecretRequestInput,
  APP_CATALOG,
  appAccountLabel,
  appAccountLimitText,
  appConnectionType,
  ConnectAppInput,
  isAccountOn,
  isMcpServerOn,
  isAppAccount,
  MAX_APP_ACCOUNTS,
  RenameAppAccountInput,
  inComposio,
  mcpApp,
  mcpAppKey,
  type McpAppKey,
  type McpAppKeyInput,
  mcpClientPage,
  appName,
  appUsageRank,
  toolkitOfSlug,
  DeskFilter,
  deskItemNotifies,
  deskSectionFor,
  NotificationSettings,
  TEST_NOTIFICATION,
  deskNotification,
  deskToast,
  type DeviceRemoved,
  type DeviceSaved,
  type NotificationDevice,
  type TestNotificationResult,
  PushSubscriptionInput,
  RegisterDeviceInput,
  ReportDeviceInput,
  type ReportDeviceResult,
  UpdateNotificationSettingsInput,
  type PushPayload,
  EMPTY_MODEL_SLOTS,
  catalogModelIds,
  isChatModel,
  MAX_MODEL_FAVORITES,
  type ModelCatalog,
  ModelFavorites,
  SetModelFavoriteInput,
  withFavorite,
  InfisicalConfig,
  InfisicalConfigInput,
  MODEL_KEY_BINDINGS,
  MODEL_KEY_NAMES,
  modelKey,
  modelType,
  AdvancedSlot,
  type AdvancedModels,
  supportsAdvancedModel,
  usedModels,
  ModelSlot,
  ModelSlots,
  OnboardingAction,
  onboardingChips,
  workersAIBaseURL,
  ACCOUNT_ID_ERROR,
  onboardingStep,
  OnboardingTransitionError,
  ProviderProblemCode,
  PutDeskItemInput,
  SaveSecretInput,
  UpdateVendorInput,
  VaultBackend,
  VENDOR_LABELS,
  type PictureOptions,
  bindingAllows,
  notificationApproval,
  notificationChoice,
  isInQuietHours,
  canApplyOnboardingAction,
  secretHint,
  localDayKey,
  suggestMcpActionClass,
  type AppCatalogItem,
  type DataDownload,
  type AppConnection,
  type AppConnectLink,
  type AppDetails,
  CODING_AGENT_LABELS,
  type CodingAgentUsageSnapshot,
  type BotRuns,
  type DeskItem,
  type DeskView,
  type ActionClass,
  type McpClientInput,
  type McpClientRequest,
  type McpServerInfo,
  type McpSignIn,
  McpSignInAgainInput,
  McpSignInCallback,
  type McpSignInStatus,
  type McpToolReview,
  ModelRef,
  type ModelVendor,
  type OnboardingState,
  type OnboardingStep,
  type ProviderProblem,
  type SecretBinding,
  type SecretMetadata,
  type SecretRequest,
  SPEECH_ONLY_VENDORS,
  type SpeechVoice,
  type TriggerEventInput,
  type VaultStatus,
  type VendorEntry,
  type ProfileEntry,
  type LimitWarning,
  changeNotificationSettings,
  limitWarnings,
  type BotDeletion,
  botAgentName,
  channelObjectName,
  groupObjectName,
  effortOf,
  slotEffort,
  withSavedComputer,
} from "@duckbot/domain";
import { APP_TOOLS_CHECKED_ON, appTools as appToolGroups } from "@duckbot/domain/app-tools";
import { migrateDurableObject } from "@duckbot/db";
import * as schema from "@duckbot/db/user-hub";
import { Agent } from "agents";
import { and, asc, eq, isNotNull, isNull, lt, lte, or } from "drizzle-orm";
import { drizzle, type DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import {
  ComposioClient,
  DEFAULT_COMPOSIO_API_URL,
  isAppToolAllowed,
  sessionConfigHash,
  timingSafeEqual,
  verifyComposioWebhook,
  type AppToolMatch,
  type AppAccess,
  type AppTarget,
  type BotApp,
  type BotAppAccount,
  type BotAppSettings,
  type ComposioAccount,
  type ComposioSessionConfig,
  type SessionAccounts,
} from "../apps/composio";
import { CloudUpdate, updateInstalled } from "../computer/agent-updates";
import { InstaboxClient } from "../computer/instabox";
import { unlinkComputer } from "../computer/computer-service";
import { AgentAssignmentGuard, assertAgentComputer } from "../computer/agent-place";
import type { HarnessEnv } from "../env";
import {
  ConnectionProblem,
  type ConnectionOptions,
  listProviderModels,
  normalAddress,
  providerBinding,
  testConnection,
} from "./custom-provider";
import { codedError, rpc } from "./errors";
import { McpAnswerError, type McpChallenge, McpClient, McpError, McpLimitError, type McpTool } from "../mcp/client";
import {
  finishMcpSignIn,
  McpClientIdError,
  type McpOAuthConnection,
  type McpOAuthOptions,
  type McpSignInPlan,
  McpRefreshError,
  McpSignInError,
  NOT_FINISHED,
  secretsOf,
  refreshMcpSignIn,
  revokeMcpSignIn,
  startMcpSignIn,
} from "../mcp/oauth";
import { type McpProblem, McpProblemError } from "../mcp/problem";
import type { McpToolRef, McpTurnTool } from "../tools/builtin";
import { mcpToolName, mcpToolPrefix, prefixesOfOldServers } from "../mcp/tool-names";
import { type VendorAccount, vendorAccount } from "../mcp/vendor-account";
import { errorFields, logEvent, redactSecrets } from "../observability/log";
import { SecretLedger } from "../permissions/redaction";
import { reviewShare, type ShareSource } from "./share-review";
import { safeSkillText } from "../skills/safety";
import type { SkillReviewPayload } from "../skills/github";
import { openSecret, resolveMasterKey, type SealedSecret, sealSecret, secretAad } from "../permissions/vault-crypto";
import { readModelCatalog } from "../turn/remote-catalog";
import { pictureModel, PictureProblem } from "../turn/pictures";
import { listVoices } from "../turn/speech";
import { catalogNeedsKey, CatalogError, discoverModels, withSlotModels, withSuggestedModels } from "./vendor-models";
import { gatewayHosts, workersBase } from "../turn/model-router";
import { InfisicalClient, InfisicalError, infisicalSource } from "../vault/infisical";
import { androidCredentials, sendAndroidPush } from "../notifications/android-push";
import { askedByDesktop, testForDesktops, type OpenDesktops } from "../notifications/open-desktops";
import { resolveVapidKeys, sendWebPush, type PushOutcome } from "../notifications/web-push";
import type { BotAgent } from "../bot/bot-agent";
import { deleteUnusedPictures, PICTURE_CLEANUP_SECONDS } from "./account-pictures";
import { accountAccess, AccountDeletion, type AccountDates } from "../account/account-deletion";
import { AccountRemoval, OUTSIDE_ATTEMPTS, type RemovedObject } from "../account/account-removal";
import { BotDeletions } from "../bot/bot-deletion";
import { DataDownloads } from "../data-download/data-downloads";
import { HUB_TABLES, readExportPage } from "../data-download/tables";
import type { ChannelDO } from "../channels/channel-do";
import type { GroupDO } from "../groups/group-do";
import type { DesktopRelay } from "../relay/desktop-relay";

/**
 * `UserHub` DO: one per User (name = userId). Holds Vault (built-in v1 and the User's Infisical
 * v2), `request_secret` cards, Model vendors and global Model Slots, onboarding, Desk, App
 * connections (Composio BYOK), custom MCP servers, Skill reviews, and Coding Agent usage.
 *
 * Callers: the Worker (RPC, after resolving the session) and `BotAgent` DOs of the same User.
 * Secret values leave this DO only through `resolveSecretValue`, and only to a host the
 * Secret's binding allows, or through `secretValuesForRedaction` to the same User's BotAgent,
 * which uses them only to scrub Memory. Composio and MCP calls run here, so their keys never leave.
 */

export class ModelKeyMissingError extends Error {
  constructor(vendor: string) {
    super(`No Model BYOK Key saved for ${vendor}`);
    this.name = "ModelKeyMissingError";
  }
}

type SlotModel = { model: ModelRef } | null | undefined;
/** The three slots, global or of one Bot. */
type ChatSlots = Partial<Record<ModelSlot, SlotModel>>;

/** The Model of a slot, when it is not the saved one. */
const changedModel = (next: SlotModel, saved: SlotModel): ModelRef | null =>
  next && !(saved && modelKey(saved.model) === modelKey(next.model)) ? next.model : null;

/** A rule conflict the Worker maps to HTTP 409 (`conflict`). */
export class HubConflictError extends Error {
  constructor(message: string) {
    super(`[conflict] ${message}`);
    this.name = "HubConflictError";
  }
}

/** Composio is not set up (no Composio BYOK Key in Vault). */
export class AppsNotConfiguredError extends Error {
  constructor() {
    super("[conflict] Add a Composio key to use Apps");
    this.name = "AppsNotConfiguredError";
  }
}

/** Starts the address of a device without a push address: a Desktop, or a blocked browser or phone. */
const NO_ADDRESS = "device:";
/**
 * Before the token of an off phone that an app removed. An earlier app then saves its new token, and the phone stays off.
 * This record is not in the list, and it goes away with the session.
 */
const REMOVED = "removed:";

type TriggerIndex = Record<string, { version: string; rows: TriggerRoute[] | null }>;

/** `OpenDesktops` in the settings. */
const OPEN_DESKTOPS_KEY = "openDesktops";

/** One device of `notificationDevices`. The session ID is only for the Worker, which finds the name with it. */
export interface SavedDevice extends Pick<NotificationDevice, "id" | "app" | "state"> {
  /** Null: saved before #226. */
  sessionId: string | null;
}

const INFISICAL_SECRET_NAME = "INFISICAL_CLIENT_SECRET";
const NOT_CONNECTED = "Infisical is not connected";
const OTHER_PROJECT = "This Secret is in another Infisical project";
/** A sign-in to an MCP server must end in this time. */
const MCP_SIGN_IN_TTL_MS = 10 * 60_000;

/** Where a sign-in to an MCP server started. The Worker takes it from the session and its configuration. */
export interface McpSignInStart {
  sessionId: string;
  redirectUrl: string;
  clientMetadataUrl: string;
}

/** The plan of a sign-in, with the two values that the callback must match. */
interface StoredMcpSignIn extends McpSignInPlan {
  state: string;
  sessionId: string;
  /** The client is from the User. */
  ownClient?: boolean;
  /** Another account of an App that has one. */
  add?: boolean;
}

/** Names in the encryption of the two sealed values, so that one cannot stand in for the other. */
const MCP_SIGN_IN = "mcp-sign-in";
const MCP_OAUTH = "mcp-oauth";

type AppAccountRow = typeof schema.appAccounts.$inferSelect;
/**
 * A finished sign-in that no account uses. Its end at the vendor could also end another sign-in to the same
 * account, so only `Disconnect` deletes it.
 */
const setAside = (row: AppAccountRow, id: string) => ({
  signIns: row.signIns.filter((s) => s !== id),
  unused: [...row.unused, id],
});
type McpServerRow = typeof schema.mcpServers.$inferSelect;
/** `annotations`: a tool from before #205 has none until its server gives a new list. */
type StoredMcpTool = McpToolReview & { inputSchema?: unknown; annotations?: McpTool["annotations"] };

/** `until`: no call goes out before this time. `resetsAt`: the time of the vendor, if it gave one. */
interface McpLimit {
  until: number;
  resetsAt: number | null;
}
/** The longest pause after a limit. Then one call finds out if the limit is over. */
const MAX_MCP_LIMIT_MS = 24 * 3600_000;
/** The pause when the vendor gives no time. */
const UNKNOWN_MCP_LIMIT_MS = 15 * 60_000;

/** What a call to an MCP server uses. `version`: the sign-in that the token is from. */
interface McpAccess {
  token: string | null;
  secrets: string[];
  version: string | null;
}
/** The detail of the problem when an App has no key, or the vendor refused it. */
const NEEDS_KEY = "It needs a new key. The User adds it in Settings.";

/** The vendor said that the key is wrong. Some vendors say it only in the error text of a tool. */
function keyRefused(key: McpAppKey | undefined, error: unknown): boolean {
  if (!key || !(error instanceof McpError)) return false;
  return error.status === 401 || (error instanceof McpAnswerError && key.check?.refused.test(error.message) === true);
}

const oauthVersion = (row: Pick<McpServerRow, "oauth"> | undefined): string => JSON.stringify(row?.oauth ?? null);

/**
 * What the User confirmed about a tool: its description, its input, and its hints. The order of keys, and of the lists that JSON Schema reads as sets, is not a part of it.
 */
function toolDefinition({ description, inputSchema, suggestedActionClass }: StoredMcpTool, hints: unknown): string {
  const sorted = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sorted);
    if (typeof value !== "object" || value === null) return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => [
        key,
        ["required", "enum", "type"].includes(key) && Array.isArray(v)
          ? v.map(canonicalJson).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
          : sorted(v),
      ]),
    );
  };
  return canonicalJson([description, sorted(inputSchema ?? { type: "object" }), suggestedActionClass, hints]);
}
/** A server can choose its texts, so a short hash is not enough here. */
const toolVersion = (tool: StoredMcpTool): string =>
  createHash("sha256")
    .update(toolDefinition(tool, tool.annotations ?? null))
    .digest("hex");
const infisicalWork = (name: string) => `infisical:${name}`;
const ONBOARDING_KEY = "onboarding";
/** The catalog Models that the last live list of a vendor did not have. */
const notOfferedKey = (vendor: ModelVendor) => `modelsNotOffered:${vendor}`;
const PROVIDER_PROBLEMS_KEY = "providerProblems";

type CustomProviderRow = typeof schema.customProviders.$inferSelect;
/** A Model of a custom provider in the database, with the ID that the provider knows. */
interface CustomModelRow {
  id: string;
  enabled: boolean;
  effort?: Effort[];
}
/** The User cancelled the test of a connection. */
const CANCELLED = { status: "cancelled" } as const;
/** One at a time, so that two providers never get the same name. */
const SAVE_CUSTOM_PROVIDER = "save-custom-provider";
const customProviderWork = (id: string) => `custom-provider:${id}`;
/** The limits that the User got a warning about, until they reset. */
const LIMIT_WARNINGS_KEY = "limitWarnings";
/** Answered Secret requests that the Bot did not get yet. */
/** `RemovedObject[]`: also each Bot that the User deleted, because its `BotAgent` keeps a mark. */
const REMOVED_OBJECTS_KEY = "account:removed-objects";
const VENDOR_LIMIT_MS = 30_000;

async function withLimit<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("The vendor did not answer")), VENDOR_LIMIT_MS);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

const UNTOLD_ANSWERS_KEY = "secret-answers-untold";

type ComputerRemoval = { account: string; computerId: string };

interface StoredOnboarding {
  step: OnboardingStep | null;
  model: ModelRef | null;
  secretRequestId: string | null;
  connectLink: string | null;
  connectLinkExpiresAt: number | null;
}

const NO_ONBOARDING: StoredOnboarding = {
  step: null,
  model: null,
  secretRequestId: null,
  connectLink: null,
  connectLinkExpiresAt: null,
};

interface RingSummary {
  timezone: string;
  day: string;
  runs: BotRuns[];
}

export class UserHub extends Agent<HarnessEnv> {
  private db!: DrizzleSqliteDODatabase<typeof schema>;
  private deletions!: BotDeletions;
  private downloads!: DataDownloads;
  private accountDeletion!: AccountDeletion;
  /** Answers in progress, by Secret request id. */
  private readonly working = new Map<string, Promise<unknown>>();

  override onError(_connectionOrError: unknown, _error?: unknown): never {
    failEvent("UserHub.error");
  }

  override onStart(): void {
    migrateDurableObject(this.ctx.storage, schema.migrations);
    this.db = drizzle(this.ctx.storage, { schema });
    this.placeOldSecrets();
    this.nameOldMcpServers();
    this.releaseOldMcpApps();
    this.matchMcpAccounts();
    this.removeOldMcpSignIns();
    this.endBrokenMcpRefreshes();
    this.deletions = this.createDeletions();
    void this.deletions
      .recover()
      .catch((error: unknown) => logEvent("warn", "bot.delete_recover_failed", errorFields(error)));
    this.downloads = this.createDownloads();
    void this.downloads
      .recover()
      .catch((error: unknown) => logEvent("warn", "data_download.recover_failed", errorFields(error)));
    this.accountDeletion = this.createAccountDeletion();
    void this.accountDeletion
      .recover()
      .catch((error: unknown) => logEvent("warn", "account.stop_recover_failed", errorFields(error)));
    // A restart can come after an answer is saved, and before the Bot gets it.
    const pending = this.untoldAnswers();
    if (pending.length)
      void this.listSchedules()
        .then(async (alarms) => {
          for (const id of pending)
            if (!(await this.secretRetry(id).recover(alarms, "requestId", id))) void this.tellBot(id);
        })
        .catch(() => logEvent("warn", "vault.answer_retry_failed"));
  }

  // ------------------------------------------------------- Account picture (M41)

  /**
   * The Worker calls it before each change of the picture. The change deletes the old file itself. If it fails or stops
   * at any step, this alarm deletes each file that the User does not use.
   */
  async planPictureCleanup(): Promise<void> {
    await this.schedule(PICTURE_CLEANUP_SECONDS, "cleanAccountPictures", {});
  }

  /** Never rename: stored alarms use this name. */
  async cleanAccountPictures(): Promise<void> {
    const done = await deleteUnusedPictures(this.env, this.userId).catch((error: unknown) => {
      logEvent("warn", "account_picture.cleanup_failed", { userId: this.userId, ...errorFields(error) });
      return false;
    });
    if (!done) await this.planPictureCleanup();
  }

  async updateCloudAgent(id: string, agent: CodingAgent, revision?: number) {
    if (agent !== "claude-code" && agent !== "codex") return false;
    const { env, userId, stub } = this;
    const update = new CloudUpdate(env.DB, userId, id, agent);
    if (revision !== undefined && !(await update.queue(revision))) return false;
    this.ctx.waitUntil(
      this.keepAliveWhile(() =>
        update.resume(
          async () => {
            const bots = await env.DB.prepare("SELECT id FROM bots WHERE user_id=?1 AND deleting_at IS NULL")
              .bind(userId)
              .all<{ id: string }>();
            const busy = await Promise.all(
              bots.results.map(async (bot) => {
                const service = await stub<BotAgent>(env.BotAgent, botAgentName(userId, bot.id));
                return (await service.listCodingRuns("active")).some((r) => r.computerId === id && r.agent === agent);
              }),
            );
            return busy.some(Boolean);
          },
          async () => {
            const row = await env.DB.prepare("SELECT account,external_id FROM computers WHERE id=?1 AND user_id=?2")
              .bind(id, userId)
              .first<{ account: string; external_id: string }>();
            if (!row) return null;
            const baseUrl = env.INSTABOX_API_URL || INSTABOX_DEFAULT_API;
            const apiKey = await this.resolveSecretValue(instaboxSecret(row.account), baseUrl + "/v1/machines");
            return updateInstalled(new InstaboxClient({ baseUrl, apiKey }), row.external_id, agent);
          },
        ),
      ),
    );
    return true;
  }

  async removeComputer(account: string, computerId: string): Promise<boolean> {
    const owned = await this.env.DB.prepare("SELECT id FROM computers WHERE user_id=?1 AND account=?2 AND id=?3")
      .bind(this.userId, account, computerId)
      .first();
    if (!owned) return false;
    await this.oneAtATime("remove:" + computerId, () =>
      this.attemptComputerRemoval({ account, computerId }, "request"),
    );
    return true;
  }

  /** Never rename. Stored alarms use this name. */
  async continueComputerRemoval(job: ComputerRemoval): Promise<void> {
    await this.oneAtATime("remove:" + job.computerId, () => this.attemptComputerRemoval(job, "alarm"));
  }

  private async attemptComputerRemoval(job: ComputerRemoval, source: "request" | "alarm"): Promise<void> {
    const { env, userId, stub } = this;
    // Save the next attempt before unlinking. After this point an SDK retry would create a second alarm.
    const retry = new BackgroundRetry(this.ctx.storage, "continueComputerRemoval", job.computerId, (id) =>
      this.cancelSchedule(id),
    );
    if (source === "request" && retry.pending) await retry.finish();
    await retry.next((seconds) => this.schedule(seconds, "continueComputerRemoval", job));
    let unlinked = false;
    try {
      // A retry can find a new link. Only the original ID can lose access or have its Runs stopped.
      await unlinkComputer(env.DB, userId, job.account, job.computerId);
      unlinked = true;
      const bots = await env.DB.prepare("SELECT id FROM bots WHERE user_id=?1 AND deleting_at IS NULL")
        .bind(userId)
        .all<{ id: string }>();
      await Promise.all(
        bots.results.map(async ({ id }) => {
          const bot = await stub<BotAgent>(env.BotAgent, botAgentName(userId, id));
          await bot.removeComputer(job.computerId);
        }),
      );
      await retry.finish();
    } catch (error) {
      retry.failed();
      if (source === "request" && !unlinked) throw error;
    }
  }

  // ---------------------------------------------------------- Delete Bot (M23)

  private createDeletions(): BotDeletions {
    const { env } = this;
    const { stub } = this;
    return new BotDeletions({
      db: this.db,
      userId: this.userId,
      env,
      bot: (id) => stub<BotAgent>(env.BotAgent, botAgentName(this.userId, id)),
      group: (id) => stub<GroupDO>(env.GroupDO, groupObjectName(this.userId, id)),
      channel: (id) => stub<ChannelDO>(env.ChannelDO, channelObjectName(this.userId, id)),
      relay: () => this.relay(),
      schedule: async (delayMs, botId) =>
        (await this.schedule(new Date(Date.now() + delayMs), "continueBotDeletion", { botId })).id,
      cancel: (id) => this.cancelSchedule(id),
      now: () => Date.now(),
      remember: (id) => {
        this.saveRemovedObjects([...this.removedObjects(), { kind: "bot", id }]);
        const index = this.triggerIndex();
        if (index[id]) {
          delete index[id];
          this.putSetting("triggerIndex", index);
        }
        const summary = this.getSetting<RingSummary>("usageRing");
        if (summary) this.putSetting("usageRing", { ...summary, runs: summary.runs.filter((row) => row.botId !== id) });
      },
      stopAttempts: () => (this.accountDeletion.removing ? OUTSIDE_ATTEMPTS : Infinity),
    });
  }

  /** Durable Objects that the removal of the account must still empty. Without private data, only IDs. */
  private removedObjects(): RemovedObject[] {
    return this.getSetting<RemovedObject[]>(REMOVED_OBJECTS_KEY) ?? [];
  }

  private saveRemovedObjects(objects: RemovedObject[]): void {
    const one = new Map(objects.map((o) => [`${o.kind}:${o.id}`, o]));
    this.putSetting(REMOVED_OBJECTS_KEY, [...one.values()]);
  }

  /**
   * Delete one Bot of this User and all its private data. The one entry for Delete Bot and for
   * account deletion (M42). `deleting` means that a step failed: the alarm continues it, and the
   * same call reports the state. The Worker refuses the Chief of Staff; M42 deletes it too.
   */
  async deleteBot(botId: string): Promise<BotDeletion> {
    return rpc(() =>
      this.keepAliveWhile(async () => {
        const result = await this.deletions.delete(botId);
        if (result.status === "deleted") await this.reassignTelegramBotIfDeleted(botId);
        return result;
      }),
    );
  }

  /** Scheduled by `BotDeletions`. Never rename: stored alarms use this name. */
  async continueBotDeletion(payload: { botId: string }): Promise<void> {
    await this.deletions.resume(payload.botId);
    const still = this.db.select().from(schema.botDeletions).where(eq(schema.botDeletions.botId, payload.botId)).get();
    if (!still) await this.reassignTelegramBotIfDeleted(payload.botId);
  }

  private async reassignTelegramBotIfDeleted(botId: string): Promise<void> {
    const chief = await this.env.DB.prepare(
      "SELECT id FROM bots WHERE user_id = ?1 AND role = 'chief-of-staff' LIMIT 1",
    )
      .bind(this.userId)
      .first<{ id: string }>();
    if (chief && chief.id !== botId) {
      await this.telegramOperation((service) => service.onBotDeleted(botId, chief.id)).catch(() => {});
    }
  }

  // --------------------------------------------------- Download your data (M42)

  private createDownloads(): DataDownloads {
    const { env } = this;
    const { stub } = this;
    return new DataDownloads({
      db: this.db,
      userId: this.userId,
      env,
      botPage: async (id, table, after) =>
        (await stub<BotAgent>(env.BotAgent, botAgentName(this.userId, id))).exportPage(table, after),
      groupPage: async (id, table, after) =>
        (await stub<GroupDO>(env.GroupDO, groupObjectName(this.userId, id))).exportPage(table, after),
      channelPage: async (id, table, after) =>
        (await stub<ChannelDO>(env.ChannelDO, channelObjectName(this.userId, id))).exportPage(table, after),
      hubPage: (table, after) => readExportPage(this.ctx.storage.sql, HUB_TABLES[table], after),
      secrets: () => this.allSecretValues(),
      tell: (id, result) => this.tellDownload(id, result),
      closeDesk: (id, why) => {
        const { deskItems: t } = schema;
        const item = and(eq(t.type, "data-download"), eq(t.refId, id));
        if (why === "gone") this.db.delete(t).where(item).run();
        else this.resolveDeskItemByRef("data-download", id, "expired");
      },
      schedule: async (delayMs, id) =>
        (await this.schedule(new Date(Date.now() + delayMs), "continueDataDownload", { id })).id,
      cancel: (id) => this.cancelSchedule(id),
      now: () => Date.now(),
    });
  }

  /** The values of the Vault, and the tokens of the MCP sign-ins. */
  private async allSecretValues(): Promise<string[]> {
    // Without the master key nothing opens, and then nothing can be removed.
    await resolveMasterKey(this.env);
    const values = await this.secretValuesForRedaction({ complete: true });
    for (const { id, oauth } of this.db
      .select()
      .from(schema.mcpServers)
      .where(isNotNull(schema.mcpServers.oauth))
      .all()) {
      // Nobody can read the tokens of a sign-in that does not open. The check for texts that look like a key stays.
      const connection = await this.unseal<McpOAuthConnection>(oauth, id, MCP_OAUTH).catch(() => null);
      if (connection) values.push(...secretsOf(connection));
    }
    return values;
  }

  /** Each Desk item has a Bot. The Chief of Staff is always there. */
  private async tellDownload(id: string, result: "ready" | "failed"): Promise<void> {
    const chief = await this.env.DB.prepare(
      "SELECT id FROM bots WHERE user_id = ?1 AND role = 'chief-of-staff' LIMIT 1",
    )
      .bind(this.userId)
      .first<{ id: string }>();
    if (!chief) return;
    await this.putDeskItemImpl({
      type: "data-download",
      botId: chief.id,
      refId: id,
      title: result === "ready" ? "Your file is ready" : "Could not prepare your file",
      body: result === "ready" ? "You can download it for 7 days." : "Nothing changed in your account.",
      meta: { result },
    });
  }

  async getDataDownload(): Promise<DataDownload> {
    return this.downloads.view();
  }

  async startDataDownload(): Promise<DataDownload> {
    return this.downloads.start();
  }

  async stopDataDownload(id: string): Promise<DataDownload> {
    return this.keepAliveWhile(() => this.downloads.stop(id));
  }

  /** The R2 object of a file that this User can download now. */
  async dataDownloadFile(id: string): Promise<{ key: string; name: string } | null> {
    return this.downloads.file(id);
  }

  /** For the account deletion: ends the work and deletes each file and each part. Safe to repeat. */
  async deleteDataDownloads(): Promise<void> {
    await this.keepAliveWhile(() => this.downloads.deleteAll());
  }

  /** Scheduled by `DataDownloads`. Never rename: stored alarms use this name. */
  async continueDataDownload(payload: { id: string }): Promise<void> {
    await this.keepAliveWhile(() => this.downloads.resume(payload.id));
  }

  // ------------------------------------------------------- Delete account (M42)

  private createAccountDeletion(): AccountDeletion {
    const { env, stub, userId } = this;
    const ids = async (table: "bots" | "groups" | "channels") =>
      (
        await env.DB.prepare(
          `SELECT id FROM ${table} WHERE user_id = ?1${table === "bots" ? " AND deleting_at IS NULL" : ""}`,
        )
          .bind(userId)
          .all<{ id: string }>()
      ).results.map((row) => row.id);
    /** All at once: one that does not answer must not hold the others, and not the next steps. */
    const each = async (work: Array<Promise<unknown>>, confirm: boolean) => {
      for (const result of await Promise.allSettled(work)) {
        if (result.status === "fulfilled") continue;
        if (confirm) throw result.reason;
        logEvent("warn", "account.stop_late", { userId, ...errorFields(result.reason) });
      }
    };
    const eachBot = async (work: (bot: BotAgent) => Promise<unknown>, confirm: boolean) =>
      each(
        (await ids("bots")).map(async (id) => work(await stub<BotAgent>(env.BotAgent, botAgentName(userId, id)))),
        confirm,
      );
    const stopHub = async () => {
      for (const call of this.mcpCalls.values()) call.abort();
      this.db.delete(schema.pushSubscriptions).run();
      const file = this.downloads.view();
      if (file.status !== "preparing") return;
      // The work ended with the first write of `stop`. Its alarm deletes the parts that a failure leaves.
      await this.downloads
        .stop(file.id)
        .catch((error: unknown) => logEvent("warn", "data_download.stop_late", { userId, ...errorFields(error) }));
    };
    const stopSurfaces = async (confirm: boolean) => {
      const [groups, channels] = await Promise.all([ids("groups"), ids("channels")]);
      const group = (id: string) => stub<GroupDO>(env.GroupDO, groupObjectName(userId, id));
      const channel = (id: string) => stub<ChannelDO>(env.ChannelDO, channelObjectName(userId, id));
      await each(
        [
          ...groups.map(async (id) => (await group(id)).stopForAccount()),
          ...channels.map(async (id) => (await channel(id)).stopForAccount()),
        ],
        confirm,
      );
    };
    const stopBots = (confirm: boolean, startedAt: number) => eachBot((bot) => bot.stopForAccount(startedAt), confirm);
    return new AccountDeletion({
      shortTestWindow: env.ENVIRONMENT === "development" && env.E2E_SHORT_REMOVAL === "on",
      db: this.db,
      userId,
      endAccess: (dates) => accountAccess().end(userId, dates),
      stopHub,
      stopSurfaces,
      stopBots,
      removal: new AccountRemoval({
        userId,
        env,
        stop: async (startedAt) => {
          await this.cancelOwnAlarms();
          await stopHub();
          await stopSurfaces(true);
          await stopBots(true, startedAt);
        },
        endConnections: () => this.endConnections(),
        deleteBot: (id) => this.deletions.delete(id),
        bot: (id) => stub<BotAgent>(env.BotAgent, botAgentName(userId, id)),
        group: (id) => stub<GroupDO>(env.GroupDO, groupObjectName(userId, id)),
        channel: (id) => stub<ChannelDO>(env.ChannelDO, channelObjectName(userId, id)),
        relay: () => this.relay(),
        deleteDownloads: () => this.downloads.deleteAll(),
        composioHook: () => this.getSetting<string>("composio:hookId"),
        objects: () => this.removedObjects(),
        saveObjects: (objects) => this.saveRemovedObjects(objects),
        destroyHub: () => this.destroy(),
        now: () => Date.now(),
      }),
      openAccess: (now) => accountAccess().open(userId, now),
      continueBots: (startedAt) => eachBot((bot) => bot.continueForAccount(startedAt), true),
      continueTasks: () => eachBot((bot) => bot.expireLeases(), true),
      revokeDesktops: () => this.relay().revokeAll(),
      sendEmail: (dates) => accountAccess().sendDate(userId, dates),
      schedule: async (delayMs) =>
        (await this.schedule(new Date(Date.now() + delayMs), "continueAccountDeletion", {})).id,
      cancel: (id) => this.cancelSchedule(id),
      now: () => Date.now(),
    });
  }

  /** Stops the account of this User at once. Returns when nobody has access any more. Safe to repeat. */
  async startAccountDeletion(): Promise<AccountDates> {
    return this.keepAliveWhile(() => this.accountDeletion.start());
  }

  /** `Keep account`: false at and after the final date. Returns when the User has access again. Safe to repeat. */
  async keepAccount(): Promise<boolean> {
    return this.keepAliveWhile(() => this.accountDeletion.keep());
  }

  /** Only a committed removal can leave this retry. Never erase a live account. */
  async finishAccountRemoval(): Promise<void> {
    const pending = await this.env.DB.prepare(
      "SELECT 1 FROM pending_hub_removal WHERE user_id=?1 AND NOT EXISTS (SELECT 1 FROM user WHERE id=?1)",
    )
      .bind(this.userId)
      .first();
    if (!pending) throw codedError("conflict", "No pending removal");
    await this.destroy();
  }

  /** The cron of the Worker, for an account whose final date is here (`AccountDeletion.wake`). */
  async wakeAccountDeletion(): Promise<void> {
    await this.accountDeletion.wake();
  }

  /** Nothing starts late in the removal: a picture cleanup, or an answer for a Bot. The deletions keep their alarms. */
  private async cancelOwnAlarms(): Promise<void> {
    this.deleteSetting(UNTOLD_ANSWERS_KEY);
    for (const { id, callback } of await this.listSchedules())
      if (!callback.startsWith("continue")) await this.cancelSchedule(id);
  }

  /**
   * As `Disconnect` for each App and each MCP server, but it waits for the vendor. It tries all of them, and then throws
   * the first failure. A connection that ended is gone from this database, so the next try has only the others.
   */
  private async endConnections(): Promise<void> {
    const ended = await Promise.allSettled([
      withLimit(this.telegramOperation((service) => service.disconnect())),
      ...this.composioAccounts().map(({ id }) => withLimit(this.removeAccount(id))),
      ...this.db
        .select()
        .from(schema.mcpServers)
        .all()
        .map(async ({ id, oauth }) => {
          if (oauth) {
            const connection = await this.unseal<McpOAuthConnection>(oauth, id, MCP_OAUTH);
            const result = await withLimit(revokeMcpSignIn(connection, this.mcpOAuthOptions()));
            if (result === "failed") throw new Error("The MCP server did not end the sign-in");
          }
          this.db.delete(schema.mcpServers).where(eq(schema.mcpServers.id, id)).run();
        }),
    ]);
    for (const result of ended) {
      // Without its key, Duck Bot cannot reach Composio at all, and more tries do not help.
      if (result.status === "rejected" && !(result.reason instanceof AppsNotConfiguredError)) throw result.reason;
    }
  }

  /** Scheduled by `AccountDeletion`. Never rename: stored alarms use this name. */
  async continueAccountDeletion(): Promise<void> {
    await this.keepAliveWhile(() => this.accountDeletion.resume());
  }

  async computerReserved(targetId: string) {
    this.refuseStoppedAccount();
    return blocksComputerRun(this.ctx.storage.kv.get<ScreenState>("screen"), targetId, Date.now());
  }

  async cancelScreenGrant(grant: string) {
    const { kv } = this.ctx.storage;
    const state = kv.get<ScreenState>("screen");
    const entry = state?.active.find((e) => e.control && "grant" in e.control && e.control.grant === grant);
    if (state && entry) {
      delete entry.control;
      kv.put("screen", state);
    }
  }

  async screen(input: Parameters<typeof screenStep>[1]) {
    this.refuseStoppedAccount();
    const { storage } = this.ctx;
    return storage.transactionSync(() => {
      const state = storage.kv.get<ScreenState>("screen") ?? { active: [], records: [] };
      const reply = screenStep(state, input, Date.now());
      storage.kv.put("screen", state);
      return reply;
    });
  }

  private refuseStoppedAccount(): void {
    if (this.accountDeletion.stopped) throw codedError("forbidden", "This account is stopped");
  }

  private readonly stub = <T>(ns: DurableObjectNamespace, name: string) =>
    agentStub(ns as unknown as DurableObjectNamespace<Agent<HarnessEnv>>, name) as unknown as Promise<T>;

  private relay(): DesktopRelay {
    const { DesktopRelay: ns } = this.env;
    return ns.get(ns.idFromName(this.userId)) as unknown as DesktopRelay;
  }

  /** A late write must not bring data of a deleted Bot back. */
  private refuseDeletedBot(botId: string): void {
    if (this.deletions.has(botId)) throw codedError("not_found", "Bot not found");
  }

  override shouldSendProtocolMessages(): boolean {
    return false;
  }

  private get userId(): string {
    return this.name;
  }

  private get allowInsecureLocalhost(): boolean {
    return this.env.ALLOW_INSECURE_LOCALHOST === "on" && this.env.ENVIRONMENT !== "production";
  }

  // ------------------------------------------------------------ settings

  private getSetting<T>(key: string): T | null {
    const row = this.db.select().from(schema.settings).where(eq(schema.settings.key, key)).get();
    return row ? (row.value as T) : null;
  }

  private putSetting(key: string, value: unknown): void {
    const updatedAt = Date.now();
    this.db
      .insert(schema.settings)
      .values({ key, value, updatedAt })
      .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedAt } })
      .run();
  }

  private deleteSetting(key: string): void {
    this.db.delete(schema.settings).where(eq(schema.settings.key, key)).run();
  }

  /** Start a full grace period on the first check of an account from an earlier version. */
  async backgroundActive(botId: string): Promise<boolean> {
    const now = Date.now();
    const visit = this.getSetting<number>("lastUserActivity");
    const last = visit ?? this.getSetting<number>("firstBackgroundCheck") ?? now;
    if (visit === null && last === now) this.putSetting("firstBackgroundCheck", last);
    if (now - last < 29 * DAY_MS) return true;
    if (this.getSetting<number>("inactivityNotice") !== last) {
      await this.putDeskItemImpl({
        botId,
        type: "routine",
        state: "resolved",
        notify: false,
        refId: `inactivity_${last}`,
        title: "Heartbeat and Dreaming pause while you're away",
        body: "They stop after 30 days without a visit and start again when you return.",
        meta: { source: "Heartbeat" },
      });
      this.putSetting("inactivityNotice", last);
    }
    // Another Surface can start its own hour just before the Hub hour ends.
    const protectedUntil = Math.max(
      visit === null ? last : visit + HOUR_MS,
      this.getSetting<number>("activityQuietUntil") ?? 0,
    );
    if (now - protectedUntil < 30 * DAY_MS || this.getSetting<number>("lastUserActivity") !== visit) return true;
    const stopped = this.getSetting<string[]>("inactiveBots") ?? [];
    if (!stopped.includes(botId)) this.putSetting("inactiveBots", [...stopped, botId]);
    return false;
  }

  /** Only a User action can restart the two alarms. A failed delivery stays pending. */
  async userActivity(sender?: "hourly"): Promise<void> {
    const now = Date.now();
    const last = this.getSetting<number>("lastUserActivity");
    if (last === null || now - last > HOUR_MS) this.putSetting("lastUserActivity", now);
    else if (sender === "hourly" && last < now) {
      // Only an overlapping sender that suppresses its own next hour needs this extension.
      // A direct HTTP action never extends that window.
      this.putSetting("activityQuietUntil", now + HOUR_MS);
    }
    const stopped = this.getSetting<string[]>("inactiveBots") ?? [];
    if (!stopped.length) return;
    await this.oneAtATime("resumeBackground", async () => {
      const pending = this.getSetting<string[]>("inactiveBots") ?? [];
      for (const id of pending) {
        if (!this.deletions.has(id)) {
          try {
            const bot = await this.stub<BotAgent>(this.env.BotAgent, botAgentName(this.userId, id));
            await bot.resumeBackground();
          } catch {
            continue;
          }
        }
        this.putSetting(
          "inactiveBots",
          (this.getSetting<string[]>("inactiveBots") ?? []).filter((bot) => bot !== id),
        );
      }
    });
  }

  async setTimezone(timezone: string, resetRing = false): Promise<void> {
    this.putSetting("timezone", timezone);
    // At sign-up there are no Bots. A Time zone change asks each Bot for its new local day.
    if (resetRing) this.putSetting("usageRing", { timezone, day: localDayKey(Date.now(), timezone), runs: [] });
  }

  async getTimezone(): Promise<string> {
    return this.getSetting<string>("timezone") ?? "UTC";
  }

  // ------------------------------------------------- M5 Shared User Memory

  /**
   * Shared Profile: one Profile for every Bot of the User. `seeded` is false until the first Bot
   * copies its Profile here (Bots that existed before M5 keep their entries).
   */
  async sharedProfile(): Promise<{ entries: ProfileEntry[]; seeded: boolean }> {
    return {
      entries: this.db
        .select()
        .from(schema.sharedProfile)
        .all()
        .sort((a, b) => a.key.localeCompare(b.key))
        .map((r) => ({ key: r.key, value: r.value, updatedAt: new Date(r.updatedAt).toISOString() })),
      seeded: this.getSetting<boolean>("sharedProfileSeeded") === true,
    };
  }

  /** Seed once (first Bot wins) or replace after a Profile change by `botId`. */
  async replaceSharedProfile(
    entries: ReadonlyArray<{ key: string; value: string }>,
    botId: string,
    mode: "seed" | "replace",
  ): Promise<ProfileEntry[]> {
    if (mode === "seed" && this.getSetting<boolean>("sharedProfileSeeded") === true) {
      return (await this.sharedProfile()).entries;
    }
    const now = Date.now();
    const keep = new Set(entries.map((e) => e.key));
    for (const row of this.db.select().from(schema.sharedProfile).all()) {
      if (!keep.has(row.key)) this.db.delete(schema.sharedProfile).where(eq(schema.sharedProfile.key, row.key)).run();
    }
    for (const e of entries) {
      const row = this.db.select().from(schema.sharedProfile).where(eq(schema.sharedProfile.key, e.key)).get();
      if (row?.value === e.value) continue;
      this.db
        .insert(schema.sharedProfile)
        .values({ key: e.key, value: e.value, updatedByBotId: botId, updatedAt: now })
        .onConflictDoUpdate({
          target: schema.sharedProfile.key,
          set: { value: e.value, updatedByBotId: botId, updatedAt: now },
        })
        .run();
    }
    this.putSetting("sharedProfileSeeded", true);
    logEvent("info", "memory.shared_profile", { botId, mode, count: entries.length });
    return (await this.sharedProfile()).entries;
  }

  /** A Long-term Memory the User marked shared (null content: no longer shared, or deleted). */
  async putSharedMemory(botId: string, memoryId: string, content: string | null): Promise<void> {
    this.refuseDeletedBot(botId);
    const id = `${botId}:${memoryId}`;
    if (content === null) {
      this.db.delete(schema.sharedMemories).where(eq(schema.sharedMemories.id, id)).run();
      return;
    }
    const now = Date.now();
    this.db
      .insert(schema.sharedMemories)
      .values({ id, botId, memoryId, content, updatedAt: now })
      .onConflictDoUpdate({ target: schema.sharedMemories.id, set: { content, updatedAt: now } })
      .run();
  }

  /** Shared Long-term Memories of the other Bots. */
  async sharedMemories(excludeBotId: string): Promise<Array<{ botId: string; memoryId: string; content: string }>> {
    return this.db
      .select()
      .from(schema.sharedMemories)
      .all()
      .filter((r) => r.botId !== excludeBotId)
      .map((r) => ({ botId: r.botId, memoryId: r.memoryId, content: r.content }));
  }

  private emailQueue: Promise<unknown> = Promise.resolve();
  private emailOperation<T>(run: (service: ResendConnection) => Promise<T>): Promise<T> {
    const next = this.emailQueue.then(() => this.keepAliveWhile(() => run(this.emailService())));
    this.emailQueue = next.catch(() => {});
    return next;
  }

  private emailService() {
    return new ResendConnection({
      origin:
        this.env.ENVIRONMENT !== "production" && this.env.EMAIL_PROVIDER === "fake"
          ? "https://app.example.org"
          : this.env.PUBLIC_URL,
      read: async () => this.ctx.storage.kv.get<StoredEmail>("email:resend"),
      write: async (state) => this.ctx.storage.kv.put("email:resend", state),
      clear: async () => void this.ctx.storage.kv.delete("email:resend"),
      seal: (key, id) => this.seal(key, id, "resend"),
      open: (value, id) => this.unseal<string>(value, id, "resend"),
      claim: async (domain, token) => {
        const result = await this.env.DB.prepare(
          "UPDATE OR IGNORE email_settings SET email_domain=?1,resend_hook=?3 WHERE user_id=?2",
        )
          .bind(domain, this.userId, token ?? null)
          .run();
        return result.meta.changes === 1;
      },
      schedule: async (seconds, id, attempt) => {
        await this.schedule(seconds, "checkEmailDomain", { id, attempt });
      },
      transport: this.env.ENVIRONMENT !== "production" && this.env.EMAIL_PROVIDER === "fake" ? fakeResend() : fetch,
    });
  }

  async receiveResendEmail(token: string, event: ResendEvent) {
    return this.keepAliveWhile(async () => {
      const state = this.ctx.storage.kv.get<StoredEmail>("email:resend");
      if (!state?.sealed || state.hook?.token !== token || this.accountDeletion.stopped) return false;
      const store = new EmailStore(this.env.DB);
      const handle = await store.handleOf(this.userId);
      const owner = handle && (await store.owner(handle));
      if (!owner || owner.userId !== this.userId) return false;
      const port = store.inboundPort({
        domain: state.view.domain,
        requireAuth: true,
        startRun: async (user, id, input) => {
          if (this.ctx.storage.kv.get<StoredEmail>("email:resend")?.hook?.token !== token) throw new ResendFailure();
          return (await this.stub<BotAgent>(this.env.BotAgent, botAgentName(user, id))).startSurfaceRun(input);
        },
      });
      return receiveResend(event, {
        ready: state.view.receiving === true,
        owner,
        port,
        save: async (bot, file, bytes) => {
          const path = chatFileKey(this.userId, bot, file.id);
          await this.env.R2.put(path, bytes, {
            httpMetadata: { contentType: file.mime },
            customMetadata: { name: encodeURIComponent(file.name.replace(/\p{Surrogate}/gu, "\ufffd")) },
          });
        },
        now: Math.floor(Date.now() / 1000),
        key: await this.unseal<string>(state.sealed, state.id, "resend"),
        secret: await this.unseal<string>(state.hook.secret, token, "resend"),
        transport:
          this.env.ENVIRONMENT !== "production" && this.env.EMAIL_PROVIDER === "fake"
            ? fakeResend(owner.accountEmail, port.domain)
            : fetch,
      });
    });
  }

  async emailConnection() {
    return this.emailOperation((service) => service.upgrade());
  }

  async changeEmailConnection(input: ConnectEmail) {
    return this.emailOperation(async (service) => {
      try {
        await service.change(input);
        return null;
      } catch (error) {
        if (error instanceof ResendFailure) return error.message;
        if (
          error instanceof Error &&
          ["Disconnect Resend first.", "This domain is already connected."].includes(error.message)
        )
          return error.message;
        return "Could not connect to Resend. Try again.";
      }
    });
  }

  async checkEmailDomain({ id, attempt }: { id: string; attempt: number }) {
    if (!this.accountDeletion.stopped) await this.emailOperation((service) => service.tick(id, attempt));
  }

  async sendResend(mail: OutboundEmail, idempotency: string) {
    return this.emailOperation(async (service) => {
      try {
        return await service.send(mail, idempotency);
      } catch (error) {
        if (error instanceof TemporaryRefusal) return { retry: error.retryAfterMs };
        return { code: error instanceof EmailSendError ? error.code : "E_SENDER_CONNECTION" };
      }
    });
  }

  // ---------------------------------------------------------------- Telegram (M27-2)

  private telegramQueue: Promise<unknown> = Promise.resolve();
  private telegramOperation<T>(run: (service: TelegramConnection) => Promise<T>): Promise<T> {
    const next = this.telegramQueue.then(() => this.keepAliveWhile(() => run(this.telegramService())));
    this.telegramQueue = next.catch(() => {});
    return next;
  }

  private telegramService(): TelegramConnection {
    return new TelegramConnection({
      origin: this.env.PUBLIC_URL,
      apiBaseUrl: this.env.ENVIRONMENT !== "production" ? this.env.TELEGRAM_API_URL : undefined,
      now: () => Date.now(),
      read: async () => this.ctx.storage.kv.get<StoredTelegram>("telegram:connection"),
      write: async (state) => this.ctx.storage.kv.put("telegram:connection", state),
      clear: async () => void this.ctx.storage.kv.delete("telegram:connection"),
      seal: (value, id) => this.seal(value, id, "telegram"),
      open: (sealed, id) => this.unseal<string>(sealed, id, "telegram"),
      defaultBotId: async () => {
        const row = await this.env.DB.prepare(
          "SELECT id FROM bots WHERE user_id = ?1 ORDER BY CASE WHEN role = 'chief-of-staff' THEN 0 ELSE 1 END, created_at ASC LIMIT 1",
        )
          .bind(this.userId)
          .first<{ id: string }>();
        return row?.id ?? "";
      },
      hasBot: async (botId) => {
        const row = await this.env.DB.prepare("SELECT id FROM bots WHERE user_id = ?1 AND id = ?2 LIMIT 1")
          .bind(this.userId, botId)
          .first<{ id: string }>();
        return !!row;
      },
      claimBot: async ({ hookId, telegramBotId }) => {
        try {
          const result = await this.env.DB.prepare(
            "INSERT INTO telegram_connections (user_id, hook_id, telegram_bot_id, telegram_user_id, created_at, linked_at) VALUES (?1, ?2, ?3, NULL, ?4, NULL) ON CONFLICT(user_id) DO UPDATE SET hook_id = excluded.hook_id, telegram_bot_id = excluded.telegram_bot_id, telegram_user_id = NULL, created_at = excluded.created_at, linked_at = NULL",
          )
            .bind(this.userId, hookId, telegramBotId, Date.now())
            .run();
          return result.success;
        } catch (error) {
          // Only a different User with this bot is a conflict. A database failure is not.
          if (/UNIQUE/i.test(String(error))) return false;
          throw error;
        }
      },
      claimAccount: async ({ hookId, telegramUserId, linkedAt }) => {
        try {
          const result = await this.env.DB.prepare(
            "UPDATE telegram_connections SET telegram_user_id = ?1, linked_at = ?2 WHERE user_id = ?3 AND hook_id = ?4",
          )
            .bind(telegramUserId, linkedAt, this.userId, hookId)
            .run();
          return result.meta.changes === 1;
        } catch {
          return false;
        }
      },
      releaseClaim: async () => {
        await this.env.DB.prepare("DELETE FROM telegram_connections WHERE user_id = ?1").bind(this.userId).run();
      },
      transport: (input, init) => fetch(input, init),
    });
  }

  async telegramSettings(): Promise<TelegramSettingsView> {
    this.refuseStoppedAccount();
    return this.telegramOperation((service) => service.view());
  }

  async changeTelegramConnection(
    input: ConnectTelegramInput,
  ): Promise<
    { ok: true; result: TelegramActionResult } | { ok: false; kind: string; message: string; status: number }
  > {
    this.refuseStoppedAccount();
    return this.telegramOperation(async (service) => {
      try {
        const result =
          input.action === "connect"
            ? await service.connect(input.token)
            : input.action === "new-code"
              ? await service.newCode()
              : await service.disconnect();
        return { ok: true as const, result };
      } catch (error) {
        if (error instanceof TelegramFailure) {
          return {
            ok: false as const,
            kind: error.kind,
            message: error.message,
            status: error.status ?? (error.kind === "rate_limited" ? 429 : error.kind === "unavailable" ? 502 : 400),
          };
        }
        return {
          ok: false as const,
          kind: "unavailable",
          message: "Could not reach Telegram. Try again.",
          status: 502,
        };
      }
    });
  }

  async updateTelegramSettings(
    input: UpdateTelegramSettingsInput,
  ): Promise<{ ok: true; settings: TelegramSettingsView } | { ok: false; message: string; status: number }> {
    this.refuseStoppedAccount();
    return this.telegramOperation(async (service) => {
      try {
        const settings = await service.update(input);
        return { ok: true as const, settings };
      } catch (error) {
        if (error instanceof TelegramFailure) {
          return { ok: false as const, message: error.message, status: error.status ?? 400 };
        }
        return { ok: false as const, message: "Could not save Telegram settings.", status: 500 };
      }
    });
  }

  async receiveTelegramWebhook(hookId: string, secretHeader: string, rawBody: ArrayBuffer): Promise<boolean> {
    if (this.accountDeletion.stopped) return false;
    return this.telegramOperation((service) => service.receiveWebhook(hookId, secretHeader, rawBody));
  }

  // ---------------------------------------------------------------- Vault

  /** The custom provider of a key, for the row of the key in Settings. */
  private keyOwner(keyName: string): Pick<SecretMetadata, "provider"> {
    const row = this.customProviderByKey(keyName);
    return row ? { provider: { id: row.id, name: row.name } } : {};
  }

  private toMetadata(row: typeof schema.secrets.$inferSelect): SecretMetadata {
    return {
      ...this.keyOwner(row.name),
      id: row.id,
      name: row.name,
      kind: row.kind,
      backend: "built-in",
      vendor: (row.vendor as ModelVendor | null) ?? null,
      binding: row.binding as SecretBinding,
      hint: row.hint,
      lastUsedOn: row.lastUsedOn,
      available: true,
      createdAt: new Date(row.createdAt).toISOString(),
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  }

  private toExternalMetadata(row: typeof schema.externalSecrets.$inferSelect): SecretMetadata {
    return {
      ...this.keyOwner(row.name),
      id: row.id,
      name: row.name,
      kind: row.kind as SecretMetadata["kind"],
      backend: "infisical",
      vendor: (row.vendor as ModelVendor | null) ?? null,
      binding: row.binding as SecretBinding,
      hint: row.hint,
      lastUsedOn: row.lastUsedOn,
      available: row.source !== null && row.source === this.currentSource(),
      createdAt: new Date(row.createdAt).toISOString(),
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  }

  /** Place of the Infisical project that is connected now. */
  private currentSource(): string | null {
    const config = this.getSetting<InfisicalConfig>("infisical");
    return config ? infisicalSource(config) : null;
  }

  /** Rows from before `source`: Duck Bot refused to disconnect then, so they are in the connected project. */
  private placeOldSecrets(): void {
    const source = this.currentSource();
    if (source)
      this.db.update(schema.externalSecrets).set({ source }).where(isNull(schema.externalSecrets.source)).run();
  }

  /**
   * The Secrets of the connected Infisical project. Every use reads them here: a row of another
   * project must never give the value of a different Secret with the same name.
   */
  private availableExternal() {
    const source = this.currentSource();
    if (!source) return [];
    return this.db.select().from(schema.externalSecrets).where(eq(schema.externalSecrets.source, source)).all();
  }

  async listSecrets(): Promise<SecretMetadata[]> {
    const builtIn = this.db
      .select()
      .from(schema.secrets)
      .all()
      // The Infisical client secret is plumbing, not a User Secret.
      .filter((r) => r.name !== INFISICAL_SECRET_NAME)
      .map((r) => this.toMetadata(r));
    const external = this.db
      .select()
      .from(schema.externalSecrets)
      .all()
      .map((r) => this.toExternalMetadata(r));
    return [...builtIn, ...external].sort((a, b) => a.name.localeCompare(b.name));
  }

  private secretExists(name: string): boolean {
    return (
      this.db.select({ id: schema.secrets.id }).from(schema.secrets).where(eq(schema.secrets.name, name)).get() !==
        undefined || this.availableExternal().some((r) => r.name === name)
    );
  }

  /**
   * Upsert by name. The value is stored at once (sealed, or written to Infisical) and never
   * returned. A `requestId` answers a masked card: the card's name, kind, and binding win.
   */
  async saveSecret(raw: unknown): Promise<SecretMetadata> {
    return rpc(() => {
      const input = SaveSecretInput.parse(raw);
      const save = () => this.saveSecretImpl(input);
      return input.requestId ? this.oneAtATime(input.requestId, save) : save();
    });
  }

  /**
   * `alsoSave` runs in the transaction that saves the row of the Secret. With `keepUnknown`, a Secret in Infisical
   * that Duck Bot does not know stays as it is, and this throws an `InfisicalError` with the status 409.
   */
  private async saveSecretImpl(
    raw: SaveSecretInput,
    alsoSave: () => void = () => undefined,
    keepUnknown = false,
  ): Promise<SecretMetadata> {
    let input = raw;
    let request: SecretRequest | null = null;
    if (input.requestId) {
      request = await this.getSecretRequest(input.requestId);
      if (!request || request.status !== "pending") throw new HubConflictError("This request is no longer open");
      input = { ...input, name: request.name, kind: request.kind, vendor: request.vendor, binding: request.binding };
    }
    input = this.withProviderHost(input);
    if (input.name === COMPOSIO_KEY_NAME) await this.testComposioKey(input.value);
    // One answer has both values of Workers AI. Check the account ID before anything is saved.
    const workersAI = request?.kind === "model-key" && request.vendor === "workers-ai";
    if (workersAI && !input.accountId && !this.hasWorkersAccount()) {
      throw codedError("bad_request", ACCOUNT_ID_ERROR);
    }
    const accountId = workersAI ? input.accountId : undefined;
    const write = (saveRow: () => void) =>
      this.ctx.storage.transactionSync(() => {
        if (input.kind === "model-key" && input.vendor) {
          this.clearProviderProblem(input.vendor);
          // A different key can have different Models.
          this.putSetting(notOfferedKey(input.vendor), []);
        } else this.clearProviderProblem(this.customProviderByKey(input.name)?.id ?? null);
        if (accountId)
          this.setWorkersAccount(accountId, this.getSetting<StoredOnboarding>(ONBOARDING_KEY)?.model?.model);
        saveRow();
        alsoSave();
      });
    const backend: VaultBackend =
      input.kind === "infisical" ? "built-in" : (input.backend ?? (await this.vaultStatus()).defaultBackend);
    let meta: SecretMetadata;
    if (backend === "infisical") {
      meta = await this.oneAtATime(infisicalWork(input.name), () => this.saveToInfisical(input, write, keepUnknown));
    } else {
      const existing = this.db.select().from(schema.secrets).where(eq(schema.secrets.name, input.name)).get();
      const id = existing?.id ?? `sec_${crypto.randomUUID()}`;
      const master = await resolveMasterKey(this.env);
      const sealed = await sealSecret(master, input.value, secretAad(this.userId, id, input.name));
      const nowMs = Date.now();
      const row = {
        id,
        name: input.name,
        kind: input.kind,
        vendor: input.vendor,
        binding: input.binding,
        hint: secretHint(input.value),
        ...sealed,
        keyVersion: 1,
        lastUsedOn: this.lastUsedOn(input.name),
        createdAt: existing?.createdAt ?? nowMs,
        updatedAt: nowMs,
      };
      write(() => {
        this.db.delete(schema.externalSecrets).where(eq(schema.externalSecrets.name, input.name)).run();
        if (existing) this.db.update(schema.secrets).set(row).where(eq(schema.secrets.id, id)).run();
        else this.db.insert(schema.secrets).values(row).run();
      });
      meta = this.toMetadata(row);
    }
    if (request) {
      this.closeSecretRequest(request, "saved");
      await this.afterSecretRequestSaved(request);
    }
    if (input.kind === "model-key" && input.vendor) this.ensureVendor(input.vendor);
    logEvent("info", "vault.saved", { userId: this.userId, secretId: meta.id, kind: input.kind, backend });
    if (request) await this.tellBot(request.id);
    return meta;
  }

  /**
   * The host of a key can be wrong in the request: an app does not know the address of the old provider
   * `openai-compatible`, and another host for the key of a custom provider needs a test first.
   */
  private withProviderHost(input: SaveSecretInput): SaveSecretInput {
    const provider = this.customProviderByKey(input.name);
    if (provider) {
      if (input.kind !== "model-key" || input.binding.host !== providerBinding(provider.baseUrl)?.host)
        throw new HubConflictError("Change the address of this provider in Models.");
      return input;
    }
    if (input.kind !== "model-key" || input.vendor !== "openai-compatible" || input.binding.host !== "localhost")
      return input;
    const row = this.db.select().from(schema.vendors).where(eq(schema.vendors.vendor, input.vendor)).get();
    const host = row?.baseUrl ? providerBinding(row.baseUrl)?.host : undefined;
    return host ? { ...input, binding: { ...input.binding, host } } : input;
  }

  private externalRow(column: typeof schema.externalSecrets.id | typeof schema.externalSecrets.name, value: string) {
    return this.db.select().from(schema.externalSecrets).where(eq(column, value)).get();
  }

  private async saveToInfisical(
    input: SaveSecretInput,
    write: (saveRow: () => void) => void,
    keepUnknown: boolean,
  ): Promise<SecretMetadata> {
    const { client, source } = await this.infisical();
    // The row can be from another project. Then a Secret with this name here is a different one.
    const before = this.externalRow(schema.externalSecrets.name, input.name);
    await client.setSecretValue(input.name, input.value, {
      overwrite: before ? before.source === source : !keepUnknown,
    });
    // The time after the write: a Model request that read the old key during the write is older.
    const nowMs = Date.now();
    const existing = this.externalRow(schema.externalSecrets.name, input.name);
    const row = {
      id: existing?.id ?? `sec_${crypto.randomUUID()}`,
      name: input.name,
      backend: "infisical" as const,
      kind: input.kind,
      vendor: input.vendor,
      binding: input.binding,
      hint: secretHint(input.value),
      source,
      lastUsedOn: this.lastUsedOn(input.name),
      createdAt: existing?.createdAt ?? nowMs,
      updatedAt: nowMs,
    };
    write(() => {
      // One name, one backend: drop a built-in copy.
      this.db.delete(schema.secrets).where(eq(schema.secrets.name, input.name)).run();
      if (existing) this.db.update(schema.externalSecrets).set(row).where(eq(schema.externalSecrets.id, row.id)).run();
      else this.db.insert(schema.externalSecrets).values(row).run();
    });
    return this.toExternalMetadata(row);
  }

  /**
   * Delete one Secret. If Infisical does not delete the value, this throws and the row stays: the
   * User decides about another try. `keepValue` removes only the row of a Secret in Infisical.
   */
  async deleteSecret(id: string, keepValue = false): Promise<boolean> {
    return rpc(() => this.deleteSecretImpl(id, keepValue));
  }

  private async deleteSecretImpl(id: string, keepValue: boolean): Promise<boolean> {
    const builtIn = this.db
      .select({
        id: schema.secrets.id,
        name: schema.secrets.name,
        kind: schema.secrets.kind,
        vendor: schema.secrets.vendor,
      })
      .from(schema.secrets)
      .where(eq(schema.secrets.id, id))
      .get();
    if (builtIn) {
      this.db.delete(schema.secrets).where(eq(schema.secrets.id, id)).run();
      this.syncAppForSecret(builtIn.name);
      if (builtIn.kind === "model-key") this.clearProviderProblem(this.providerOfKey(builtIn));
      return true;
    }
    const name = this.externalRow(schema.externalSecrets.id, id)?.name;
    if (!name) return false;
    return this.oneAtATime(infisicalWork(name), () => this.deleteFromInfisical(id, keepValue));
  }

  private async deleteFromInfisical(id: string, keepValue: boolean): Promise<boolean> {
    const ext = this.externalRow(schema.externalSecrets.id, id);
    if (!ext) return false;
    if (!keepValue) {
      const { client, source } = await this.infisical();
      if (source !== ext.source) throw new HubConflictError(OTHER_PROJECT);
      try {
        await client.deleteSecret(ext.name);
      } catch (error) {
        logEvent("warn", "vault.infisical_delete_failed", { userId: this.userId, secretId: id, ...errorFields(error) });
        throw error;
      }
    }
    this.db.delete(schema.externalSecrets).where(eq(schema.externalSecrets.id, id)).run();
    this.syncAppForSecret(ext.name);
    if (ext.kind === "model-key") this.clearProviderProblem(this.providerOfKey(ext));
    return true;
  }

  /**
   * Plaintext for one outbound request. Only for a URL whose host matches the Secret's binding
   * (or a configured gateway). Never log or persist the result.
   */
  async resolveSecretValue(name: string, url: string): Promise<string> {
    const value = await this.useSecret(name, url);
    if (value === null) throw new ModelKeyMissingError(name);
    return value;
  }

  /**
   * The one place that opens a value for a use.
   * Without `url`, the value stays inside this DO. Null: no such Secret, or it is not available.
   */
  private async useSecret(name: string, url?: string): Promise<string | null> {
    // The key of Infisical opens the values for redaction, also in a stopped account.
    if (name !== INFISICAL_SECRET_NAME && !this.accountDeletion.allowsSecret(name)) this.refuseStoppedAccount();
    const { row, found } = this.findSecret(name);
    if (!found) return null;
    if (url !== undefined && !bindingAllows(found.binding as SecretBinding, url, gatewayHosts(this.env))) {
      throw new Error("Secret binding does not allow this host");
    }
    const value = row
      ? await openSecret(await resolveMasterKey(this.env), row, secretAad(this.userId, row.id, row.name))
      : await (await this.infisical()).client.getSecretValue(name);
    this.recordUse(row ? schema.secrets : schema.externalSecrets, found);
    return value;
  }

  /** `row`: the value is in built-in Vault. */
  private findSecret(name: string) {
    const row = this.db.select().from(schema.secrets).where(eq(schema.secrets.name, name)).get();
    return { row, found: row ?? this.availableExternal().find((r) => r.name === name) };
  }

  /** Save the date, one time each day. A use never fails because of it. */
  private recordUse(
    table: typeof schema.secrets | typeof schema.externalSecrets,
    row: { id: string; lastUsedOn: string | null },
  ): void {
    try {
      const today = localDayKey(Date.now(), this.getSetting<string>("timezone") ?? "UTC");
      if (row.lastUsedOn !== today) this.db.update(table).set({ lastUsedOn: today }).where(eq(table.id, row.id)).run();
    } catch (error) {
      logEvent("warn", "vault.last_use_failed", { userId: this.userId, secretId: row.id, ...errorFields(error) });
    }
  }

  /** A new value, or a new place for it, keeps the date. */
  private lastUsedOn(name: string): string | null {
    const read = (table: typeof schema.secrets | typeof schema.externalSecrets) =>
      this.db.select({ on: table.lastUsedOn }).from(table).where(eq(table.name, name)).get()?.on;
    return read(schema.secrets) ?? read(schema.externalSecrets) ?? null;
  }

  /** The text without Vault values, for a conversation summary. The values stay here. */
  async redactVaultValues(text: string): Promise<string> {
    return redactSecrets(text, await this.secretValuesForRedaction());
  }

  /**
   * Every stored Secret value of this User, for redaction only (ADR 0008, D4). The User's own
   * BotAgent keeps the list in memory and scrubs Memory writes with it. Never log or persist it.
   * Infisical values are best effort: an unreachable Infisical skips them, pattern redaction still runs.
   * `complete`: throw instead, for a file that leaves Duck Bot.
   */
  async secretValuesForRedaction({ complete = false }: { complete?: boolean } = {}): Promise<string[]> {
    const values: string[] = [];
    const rows = this.db.select().from(schema.secrets).all();
    if (rows.length > 0) {
      const master = await resolveMasterKey(this.env);
      for (const row of rows) {
        try {
          values.push(await openSecret(master, row, secretAad(this.userId, row.id, row.name)));
        } catch {
          if (complete) throw new Error("Cannot check all Secret values.");
        }
      }
    }
    const external = this.availableExternal();
    if (external.length > 0) {
      try {
        const { client } = await this.infisical();
        for (const ext of external) {
          const value = await client.getSecretValue(ext.name).catch((error: unknown) => {
            if (complete) throw error;
            return null;
          });
          if (value) values.push(value);
        }
      } catch (error) {
        if (complete) throw error;
        logEvent("warn", "vault.redaction_values_failed", { userId: this.userId, ...errorFields(error) });
      }
    }
    const telegramSecrets = await this.telegramService()
      .secretValues()
      .catch((error: unknown) => {
        if (complete) throw error;
        return [] as string[];
      });
    values.push(...telegramSecrets);
    return values;
  }

  /** Value for use inside this DO only (Composio, MCP auth). Never returned over RPC. */
  private async internalSecret(name: string): Promise<string | null> {
    return this.useSecret(name);
  }

  private customProvider(id: string): CustomProviderRow | undefined {
    return this.db.select().from(schema.customProviders).where(eq(schema.customProviders.id, id)).get();
  }

  private customProviderByKey(keyName: string): CustomProviderRow | undefined {
    return this.db.select().from(schema.customProviders).where(eq(schema.customProviders.keyName, keyName)).get();
  }

  private providerOfKey(key: { name: string; vendor: string | null }): string | null {
    return key.vendor ?? this.customProviderByKey(key.name)?.id ?? null;
  }

  /**
   * `provider`: see `providerOf`. `saved`: also a key that is not available now. For the first run only, never for a
   * use.
   */
  private modelKeyRow(provider: string, saved = false): { name: string; updatedAt: number } | null {
    const mine = (r: { name: string; vendor: string | null }) => this.providerOfKey(r) === provider;
    const builtIn = this.db.select().from(schema.secrets).where(eq(schema.secrets.kind, "model-key")).all().find(mine);
    if (builtIn) return builtIn;
    const external = saved ? this.db.select().from(schema.externalSecrets).all() : this.availableExternal();
    return external.find((r) => r.kind === "model-key" && mine(r)) ?? null;
  }

  async hasModelKey(provider?: string): Promise<boolean> {
    if (provider) return this.modelKeyRow(provider) !== null;
    const builtIn = this.db.select().from(schema.secrets).where(eq(schema.secrets.kind, "model-key")).all();
    return builtIn.length > 0 || this.availableExternal().some((r) => r.kind === "model-key");
  }

  /** Model BYOK Key of a provider (`providerOf`), for the given Model endpoint URL. */
  async resolveModelKey(provider: string, url: string): Promise<string> {
    const row = this.modelKeyRow(provider);
    if (!row) throw new ModelKeyMissingError(provider);
    return this.resolveSecretValue(row.name, url);
  }

  // --------------------------------------------------- provider problems

  private providerProblems(): Partial<Record<string, ProviderProblem>> {
    return this.getSetting<Partial<Record<string, ProviderProblem>>>(PROVIDER_PROBLEMS_KEY) ?? {};
  }

  private clearProviderProblem(vendor: string | null): void {
    const { [vendor ?? ""]: problem, ...rest } = this.providerProblems();
    if (problem) this.putSetting(PROVIDER_PROBLEMS_KEY, rest);
  }

  /**
   * The result of a Model request: a problem code, or `null` after a success. `keyReadAt` is the time when
   * the Bot asked for the key. A result of a key that the User replaced or deleted changes nothing.
   */
  async reportModelRequest(provider: string, raw: ProviderProblemCode | null, keyReadAt: number): Promise<void> {
    const code = ProviderProblemCode.nullable().parse(raw);
    const key = this.modelKeyRow(provider);
    if (!key || key.updatedAt > keyReadAt) return;
    if (!code) return this.clearProviderProblem(provider);
    const problems = this.providerProblems();
    const known = problems[provider]?.code === code;
    this.putSetting(PROVIDER_PROBLEMS_KEY, {
      ...problems,
      [provider]: { code, at: new Date().toISOString() },
    });
    if (!known) logEvent("warn", "models.provider_problem", { userId: this.userId, vendor: provider, code });
  }

  // ------------------------------------------------- Infisical (Vault v2)

  async vaultStatus(): Promise<VaultStatus> {
    const config = this.getSetting<InfisicalConfig>("infisical");
    return {
      defaultBackend: config?.defaultBackend ?? "built-in",
      infisical: config ? InfisicalConfig.parse(config) : null,
    };
  }

  private async infisical(): Promise<{ client: InfisicalClient; source: string }> {
    const config = this.getSetting<InfisicalConfig>("infisical");
    if (!config) throw new HubConflictError(NOT_CONNECTED);
    const clientSecret = await this.internalSecret(INFISICAL_SECRET_NAME);
    if (!clientSecret) throw new HubConflictError(NOT_CONNECTED);
    const client = new InfisicalClient({ config, clientSecret, allowInsecureLocalhost: this.allowInsecureLocalhost });
    return { client, source: infisicalSource(config) };
  }

  /** Connect the User's Infisical (Universal Auth). Verifies the login before it saves anything. */
  async connectInfisical(raw: unknown): Promise<VaultStatus> {
    return rpc(() => this.connectInfisicalImpl(raw));
  }

  private async connectInfisicalImpl(raw: unknown): Promise<VaultStatus> {
    const input = InfisicalConfigInput.parse(raw);
    const { clientSecret, ...rest } = input;
    const config: InfisicalConfig = { ...rest, connectedAt: new Date().toISOString() };
    const client = new InfisicalClient({ config, clientSecret, allowInsecureLocalhost: this.allowInsecureLocalhost });
    await client.verify();
    const host = new URL(config.siteUrl).host;
    // The client secret is sealed in built-in Vault (never in Infisical itself).
    await this.saveSecret({
      name: INFISICAL_SECRET_NAME,
      kind: "infisical",
      vendor: null,
      binding: { host, header: "x-infisical-client-secret", scheme: "" },
      value: clientSecret,
      backend: "built-in",
    });
    this.putSetting("infisical", config);
    logEvent("info", "vault.infisical_connected", { userId: this.userId });
    return this.vaultStatus();
  }

  async setDefaultBackend(backend: VaultBackend): Promise<VaultStatus> {
    return rpc(() => this.setDefaultBackendImpl(backend));
  }

  private async setDefaultBackendImpl(backend: VaultBackend): Promise<VaultStatus> {
    const config = this.getSetting<InfisicalConfig>("infisical");
    if (backend === "infisical" && !config) throw new HubConflictError("Connect Infisical first");
    if (config) this.putSetting("infisical", { ...config, defaultBackend: backend });
    return this.vaultStatus();
  }

  /**
   * Disconnect Infisical. It never asks Infisical, so it works also when Infisical does not answer.
   * The sign-in data goes away. The values stay in Infisical, and their rows are not available.
   */
  async disconnectInfisical(): Promise<VaultStatus> {
    return rpc(() => this.disconnectInfisicalImpl());
  }

  private async disconnectInfisicalImpl(): Promise<VaultStatus> {
    this.ctx.storage.transactionSync(() => {
      this.db.delete(schema.secrets).where(eq(schema.secrets.name, INFISICAL_SECRET_NAME)).run();
      this.deleteSetting("infisical");
    });
    logEvent("info", "vault.infisical_disconnected", { userId: this.userId });
    return this.vaultStatus();
  }

  /**
   * M3 seam: an Infisical Agent Vault proxy session for outbound tool HTTP on a Computer or
   * Desktop. Only `http` services; Database and SSH never go through Agent Vault.
   */
  async createAgentVaultSession(input: {
    label: string;
    ttlSeconds: number;
    services: Array<{ type: string; name: string; hostPattern: string; secretName: string; allowedMethods?: string[] }>;
  }): Promise<{ sessionToken: string }> {
    const config = this.getSetting<InfisicalConfig>("infisical");
    if (!config?.agentVaultProjectId) throw new HubConflictError("Agent Vault is not configured");
    const { client, source } = await this.infisical();
    const names = input.services.map((service) => service.secretName);
    const rows = this.db
      .select()
      .from(schema.externalSecrets)
      .all()
      .filter((row) => names.includes(row.name));
    if (rows.some((row) => row.source !== source)) throw new HubConflictError(OTHER_PROJECT);
    const session = await client.createAgentVaultSession({ projectId: config.agentVaultProjectId, ...input });
    for (const row of rows) this.recordUse(schema.externalSecrets, row);
    return session;
  }

  // ------------------------------------------------------ request_secret

  async createSecretRequest(raw: unknown, botId: string): Promise<SecretRequest> {
    return rpc(() => this.createSecretRequestImpl(raw, botId));
  }

  private async createSecretRequestImpl(raw: unknown, botId: string): Promise<SecretRequest> {
    this.refuseDeletedBot(botId);
    const input = CreateSecretRequestInput.parse(raw);
    const row = {
      id: `sreq_${crypto.randomUUID()}`,
      botId,
      name: input.name,
      kind: input.kind,
      vendor: input.vendor,
      binding: input.binding,
      purpose: input.purpose,
      status: "pending" as const,
      createdAt: Date.now(),
      resolvedAt: null,
    };
    this.db.insert(schema.secretRequests).values(row).run();
    logEvent("info", "vault.request_created", { userId: this.userId, botId, kind: input.kind });
    return this.toRequest(row);
  }

  async getSecretRequest(id: string): Promise<SecretRequest | null> {
    const row = this.db.select().from(schema.secretRequests).where(eq(schema.secretRequests.id, id)).get();
    return row ? this.toRequest(row) : null;
  }

  /**
   * `Not now`: close the card and tell the Bot, so that it does not wait. The first answer wins:
   * a card that another Surface already answered comes back with that answer.
   */
  async cancelSecretRequest(id: string): Promise<SecretRequest | null> {
    return this.oneAtATime(id, async () => {
      const request = await this.getSecretRequest(id);
      if (request?.status !== "pending") return request;
      this.closeSecretRequest(request, "cancelled");
      // Onboarding goes back one step: choose a Model (A2), or the chips (A4).
      const stored = this.getSetting<StoredOnboarding>(ONBOARDING_KEY);
      if (stored?.secretRequestId === id) {
        this.putSetting(ONBOARDING_KEY, { ...stored, step: null, secretRequestId: null });
      }
      logEvent("info", "vault.request_cancelled", { userId: this.userId, botId: request.botId, kind: request.kind });
      await this.tellBot(id);
      return this.getSecretRequest(id);
    });
  }

  /** Names that this Bot asked for, where the last answer was `Not now` and Vault cannot give such a Secret. */
  async declinedSecretNames(botId: string): Promise<string[]> {
    const last = new Map(
      this.db
        .select()
        .from(schema.secretRequests)
        .where(eq(schema.secretRequests.botId, botId))
        .orderBy(asc(schema.secretRequests.createdAt))
        .all()
        .map((r) => [r.name, r.status]),
    );
    const stored = new Set((await this.listSecrets()).filter((s) => s.available).map((s) => s.name));
    return [...last].filter(([name, status]) => status === "cancelled" && !stored.has(name)).map(([name]) => name);
  }

  /** Ids of answered requests that the Bot did not get yet. */
  private untoldAnswers(): string[] {
    return this.getSetting<string[]>(UNTOLD_ANSWERS_KEY) ?? [];
  }

  private secretRetry(id: string) {
    return new BackgroundRetry(this.ctx.storage, "retrySecretAnswer", id, (alarm) => this.cancelSchedule(alarm));
  }

  private async tellBot(requestId: string): Promise<void> {
    await this.retrySecretAnswer({ requestId }).catch(() => logEvent("error", "vault.answer_retry_failed"));
  }

  /** Never rename. A stored alarm only reports the saved answer. */
  async retrySecretAnswer({ requestId }: { requestId: string }): Promise<void> {
    const retry = this.secretRetry(requestId);
    if (!this.untoldAnswers().includes(requestId)) return;
    try {
      const request = await this.getSecretRequest(requestId);
      if (request && request.status !== "pending") await this.reportSecretAnswer(request, request.status);
    } catch {
      await retry.next((seconds) => this.schedule(seconds, "retrySecretAnswer", { requestId }));
      retry.failed();
      return;
    }
    this.putSetting(
      UNTOLD_ANSWERS_KEY,
      this.untoldAnswers().filter((id) => id !== requestId),
    );
    await retry.finish();
  }

  /**
   * One change at a time for each card and for each Infisical Secret. Saving can take a moment, and
   * `Not now` or a delete must not mix with it.
   */
  private async oneAtATime<T>(key: string, work: () => Promise<T>): Promise<T> {
    const before = this.working.get(key) ?? Promise.resolve();
    const mine = before.catch(() => undefined).then(work);
    this.working.set(key, mine);
    try {
      return await mine;
    } finally {
      if (this.working.get(key) === mine) this.working.delete(key);
    }
  }

  private closeSecretRequest(request: SecretRequest, status: "saved" | "cancelled"): void {
    const nowMs = Date.now();
    this.db
      .update(schema.secretRequests)
      .set({ status, resolvedAt: nowMs })
      .where(eq(schema.secretRequests.id, request.id))
      .run();
    this.putSetting(UNTOLD_ANSWERS_KEY, [...this.untoldAnswers(), request.id]);
    this.db
      .update(schema.deskItems)
      .set({
        state: "resolved",
        title: request.name,
        body: status === "saved" ? "Saved to your Vault" : "Not added",
        updatedAt: nowMs,
      })
      .where(and(eq(schema.deskItems.type, "secret-request"), eq(schema.deskItems.refId, request.id)))
      .run();
  }

  /** Tell the Bot and its open Surfaces how the User answered. Name and status only, never the value. */
  private async reportSecretAnswer(request: SecretRequest, status: "saved" | "cancelled"): Promise<void> {
    const bot = (await agentStub(
      this.env.BotAgent as unknown as DurableObjectNamespace<Agent<HarnessEnv>>,
      `${this.userId}:${request.botId}`,
    )) as unknown as Pick<BotAgent, "secretRequestAnswered">;
    await bot.secretRequestAnswered({ requestId: request.id, name: request.name, status });
  }

  private toRequest(row: typeof schema.secretRequests.$inferSelect): SecretRequest {
    return {
      id: row.id,
      botId: row.botId,
      name: row.name,
      kind: row.kind as SecretRequest["kind"],
      vendor: (row.vendor as ModelVendor | null) ?? null,
      binding: row.binding as SecretBinding,
      purpose: row.purpose,
      status: row.status,
      createdAt: new Date(row.createdAt).toISOString(),
      resolvedAt: row.resolvedAt === null ? null : new Date(row.resolvedAt).toISOString(),
    };
  }

  /** Onboarding side effects of a saved card (A3 key -> Main Model set -> A4). */
  private async afterSecretRequestSaved(request: SecretRequest): Promise<void> {
    const stored = this.getSetting<StoredOnboarding>(ONBOARDING_KEY) ?? NO_ONBOARDING;
    if (stored.secretRequestId !== request.id) return;
    if (request.kind === "model-key" && stored.model) {
      const slots = await this.getModelSlots();
      if (!slots.main) {
        this.writeModelSlots({ ...slots, main: { model: stored.model, effort: "medium" } });
      }
      this.putSetting(ONBOARDING_KEY, { ...stored, step: null, secretRequestId: null });
    } else if (request.kind === "composio-key") {
      this.putSetting(ONBOARDING_KEY, { ...stored, step: "a6-google-sign-in", secretRequestId: null });
    }
  }

  // ------------------------------------------------- vendors and Model Slots

  private ensureVendor(
    vendor: ModelVendor,
    baseUrl: string | null = null,
    models: string[] = [],
    startsOn: (model: string) => boolean = () => true,
  ): void {
    const existing = this.db.select().from(schema.vendors).where(eq(schema.vendors.vendor, vendor)).get();
    if (existing) return;
    const nowMs = Date.now();
    this.db
      .insert(schema.vendors)
      .values({
        vendor,
        baseUrl,
        models: models.map((id) => ({ id, enabled: startsOn(id) })),
        createdAt: nowMs,
        updatedAt: nowMs,
      })
      .run();
  }

  /** The account ID of Workers AI is in its base URL. */
  private setWorkersAccount(accountId: string, model?: string): void {
    const baseUrl = workersAIBaseURL(accountId);
    this.ensureVendor("workers-ai", baseUrl, model ? [model] : []);
    this.db
      .update(schema.vendors)
      .set({ baseUrl, updatedAt: Date.now() })
      .where(eq(schema.vendors.vendor, "workers-ai"))
      .run();
  }

  private hasWorkersAccount(): boolean {
    const row = this.db.select().from(schema.vendors).where(eq(schema.vendors.vendor, "workers-ai")).get();
    return Boolean(row?.baseUrl);
  }

  private modelCatalog(): Promise<ModelCatalog> {
    return readModelCatalog(this.env, (refresh) => this.ctx.waitUntil(refresh));
  }

  async listVendors(): Promise<VendorEntry[]> {
    const [slots, catalog] = await Promise.all([this.getModelSlots(), this.modelCatalog()]);
    const rows = this.db.select().from(schema.vendors).all();
    const secrets = await this.listSecrets();
    const problems = this.providerProblems();
    const used = (provider: string) =>
      ModelSlot.options.filter((s) => {
        const model = slots[s]?.model;
        return model !== undefined && providerOf(model) === provider;
      });
    const custom = this.db.select().from(schema.customProviders).orderBy(asc(schema.customProviders.createdAt)).all();
    const own = custom.map((r): VendorEntry => {
      const key = secrets.find((s) => s.name === r.keyName && s.available);
      const models = (r.models as CustomModelRow[]).map((m) => ({ ...m, id: customModelRef(r.id, m.id).model }));
      return {
        vendor: "openai-compatible",
        provider: r.id,
        label: r.name,
        baseUrl: r.baseUrl,
        models: withSlotModels(models, r.id, slots),
        hasKey: key !== undefined,
        keyHint: key?.hint ?? null,
        usedBySlots: used(r.id),
        problem: problems[r.id] ?? null,
        createdAt: new Date(r.createdAt).toISOString(),
      };
    });
    const known = rows.map((r) => {
      const vendor = r.vendor as ModelVendor;
      const key = secrets.find((s) => s.kind === "model-key" && s.vendor === vendor && s.available);
      return {
        vendor,
        label: VENDOR_LABELS[vendor],
        baseUrl: r.baseUrl,
        models: withSlotModels(
          withSuggestedModels(
            r.models as VendorEntry["models"],
            vendor,
            catalogModelIds(vendor, catalog, "suggested"),
            this.getSetting<string[]>(notOfferedKey(vendor)) ?? [],
          ),
          vendor,
          slots,
        ),
        hasKey: key !== undefined,
        keyHint: key?.hint ?? null,
        usedBySlots: used(vendor),
        problem: problems[vendor] ?? null,
        createdAt: new Date(r.createdAt).toISOString(),
      };
    });
    return [...known, ...own];
  }

  async addVendor(raw: unknown): Promise<VendorEntry[]> {
    return rpc(() => this.addVendorImpl(raw));
  }

  private async addVendorImpl(raw: unknown): Promise<VendorEntry[]> {
    const input = AddVendorInput.parse(raw);
    if (input.vendor === "workers-ai") workersBase(input.baseUrl);
    if (input.vendor === "openai-compatible" && !input.baseUrl) {
      throw new HubConflictError("An OpenAI-compatible vendor needs a base URL");
    }
    this.refusePrivateBase(input.baseUrl);
    const existing = this.db.select().from(schema.vendors).where(eq(schema.vendors.vendor, input.vendor)).get();
    if (existing) throw new HubConflictError("This vendor is already added");
    const catalog = await this.modelCatalog();
    // A Model that is not for chat starts off, but not when the vendor has no Model for chat.
    const startsOn = (model: string) =>
      SPEECH_ONLY_VENDORS.includes(input.vendor) || isChatModel({ vendor: input.vendor, model }, catalog);
    this.ensureVendor(input.vendor, input.baseUrl ?? null, input.models, startsOn);
    return this.listVendors();
  }

  private refusePrivateBase(baseUrl: string | undefined): void {
    if (baseUrl && !publicHttpsAddress(baseUrl) && !this.allowInsecureLocalhost)
      throw new HubConflictError("Use a public HTTPS base URL");
  }

  /** `provider`: a `ModelVendor`, or the ID of a custom provider. */
  async updateVendor(provider: string, raw: unknown): Promise<VendorEntry[]> {
    return rpc(() => {
      const custom = CustomProviderId.safeParse(provider).data;
      return custom ? this.updateCustomModels(custom, raw) : this.updateVendorImpl(provider as ModelVendor, raw);
    });
  }

  private async updateVendorImpl(vendor: ModelVendor, raw: unknown): Promise<VendorEntry[]> {
    const input = UpdateVendorInput.parse(raw);
    const existing = this.db.select().from(schema.vendors).where(eq(schema.vendors.vendor, vendor)).get();
    if (!existing) throw new HubConflictError("Vendor not found");
    if (vendor === "workers-ai") workersBase(input.baseUrl ?? existing.baseUrl);
    this.refusePrivateBase(input.baseUrl);
    if (input.refresh) {
      if (input.models || input.baseUrl || vendor === "openai-compatible")
        throw new HubConflictError("Refresh a supported provider separately.");
      try {
        const catalog = await this.modelCatalog();
        const listed = await discoverModels(
          vendor,
          existing.baseUrl,
          (url) => this.resolveModelKey(vendor, url),
          undefined,
          catalog,
        );
        const ids = listed.map((m) => m.id);
        const current = this.db.select().from(schema.vendors).where(eq(schema.vendors.vendor, vendor)).get();
        if (!current || current.updatedAt !== existing.updatedAt) throw new Error();
        const models = existing.models as VendorEntry["models"];
        const known = new Set(models.map((m) => canonicalModelId(vendor, m.id)));
        const suggested = new Set(catalogModelIds(vendor, catalog, "suggested"));
        const liveMeta = new Map(
          listed.map((m) => [
            canonicalModelId(vendor, m.id),
            {
              ...(m.type ? { type: m.type } : {}),
              ...(m.contextWindow !== undefined ? { contextWindow: m.contextWindow } : {}),
              ...(m.maxInput !== undefined ? { maxInput: m.maxInput } : {}),
              ...(m.maxOutput !== undefined ? { maxOutput: m.maxOutput } : {}),
              ...(m.released !== undefined ? { released: m.released } : {}),
            },
          ]),
        );
        const added = listed
          .filter((m) => !known.has(canonicalModelId(vendor, m.id)))
          .map((m) => ({ ...m, enabled: suggested.has(m.id) }));
        const chat = (m: (typeof added)[number]) => isChatModel({ vendor, model: m.id }, catalog, m.type);
        input.models = [
          ...models.map((m) => {
            const meta = liveMeta.get(canonicalModelId(vendor, m.id));
            return meta ? { ...m, ...meta } : m;
          }),
          // Chat first: a long list must not lose them at the limit.
          ...added.filter(chat),
          ...added.filter((m) => !chat(m)),
        ].slice(0, 1000);
        // The live list is first: the picker does not suggest a Model that it does not have. A Model
        // that comes into the catalog later is new, so the picker can suggest it.
        // A vendor can list `nova-1-20270101` only. Its alias `nova-1` works too.
        const live = new Set([...ids, ...ids.map((id) => id.replace(/-(?:\d{8}|\d{4}-\d{2}-\d{2})$/, ""))]);
        this.putSetting(
          notOfferedKey(vendor),
          catalogModelIds(vendor, catalog).filter((id) => !live.has(id)),
        );
        // The list says that the provider answers and takes the key. It says nothing about a limit.
        const code = this.providerProblems()[vendor]?.code;
        if (code === "unavailable" || (code === "key_refused" && catalogNeedsKey(vendor)))
          this.clearProviderProblem(vendor);
      } catch (error) {
        const status = error instanceof CatalogError ? error.status : 0;
        logEvent("warn", "models.refresh_failed", { vendor, httpStatus: status, ...errorFields(error) });
        throw new HubConflictError(
          status === 401 || status === 403
            ? "Check the key and its model list permissions."
            : status === 429
              ? "The provider limited requests. Try again later."
              : "The provider model list is unavailable. Try again later.",
        );
      }
    } else if (input.models) {
      // The app sends back the full list that it got. A suggestion that the User did not change is not
      // a choice of the User, so the catalog and the live list continue to control it.
      const suggested = new Set(catalogModelIds(vendor, await this.modelCatalog(), "suggested"));
      const current = this.db.select().from(schema.vendors).where(eq(schema.vendors.vendor, vendor)).get();
      const saved = new Map((current?.models as VendorEntry["models"] | undefined)?.map((m) => [m.id, m]));
      input.models = input.models
        .filter((m) => !m.enabled || !suggested.has(m.id) || saved.has(m.id))
        // Metadata is from the vendor, never from the app. An older app does not send it back.
        .map(({ id, enabled }) => {
          const prev = saved.get(id);
          return {
            id,
            enabled,
            ...(prev?.type ? { type: prev.type } : {}),
            ...(prev?.contextWindow !== undefined ? { contextWindow: prev.contextWindow } : {}),
            ...(prev?.maxInput !== undefined ? { maxInput: prev.maxInput } : {}),
            ...(prev?.maxOutput !== undefined ? { maxOutput: prev.maxOutput } : {}),
            ...(prev?.released !== undefined ? { released: prev.released } : {}),
          };
        });
    }
    this.db
      .update(schema.vendors)
      .set({
        ...(input.baseUrl !== undefined ? { baseUrl: input.baseUrl } : {}),
        ...(input.models !== undefined ? { models: input.models } : {}),
        updatedAt: Date.now(),
      })
      .where(eq(schema.vendors.vendor, vendor))
      .run();
    return this.listVendors();
  }

  /** Remove a vendor and its Model BYOK Key. Refused while a Model Slot uses it. */
  async removeVendor(provider: string): Promise<VendorEntry[]> {
    return rpc(() => {
      const custom = CustomProviderId.safeParse(provider).data;
      if (!custom) return this.removeVendorImpl(provider as ModelVendor);
      return this.oneAtATime(customProviderWork(custom), () => this.removeCustomProvider(custom));
    });
  }

  private async removeVendorImpl(vendor: ModelVendor): Promise<VendorEntry[]> {
    await this.refuseUsedVendor(vendor);
    // The keys first: if Infisical does not delete one, the provider stays too.
    const keys = (await this.listSecrets()).filter((s) => s.kind === "model-key" && s.vendor === vendor);
    for (const key of keys) await this.deleteSecret(key.id, !key.available);
    // Infisical can answer slowly. Another Surface can select a Model of this vendor in that time.
    await this.refuseUsedVendor(vendor);
    this.db.delete(schema.vendors).where(eq(schema.vendors.vendor, vendor)).run();
    this.putSetting(notOfferedKey(vendor), []);
    return this.listVendors();
  }

  private async refuseUsedVendor(provider: string): Promise<void> {
    const slots = await this.getModelSlots();
    if (usedModels(slots).some((model) => providerOf(model) === provider)) {
      throw new HubConflictError("A Model Slot uses this vendor. Choose another Model first.");
    }
  }

  // ----------------------------------------------------- custom providers

  /** The tests that run now, by the `attempt` of the app. */
  private readonly connecting = new Map<
    string,
    { controller: AbortController; result: Promise<CustomProviderResult> }
  >();

  /** The last cancelled attempts that did not run at that time: the cancel can come first, or the attempt can wait. */
  private readonly cancelled = new Set<string>();

  /** For the requests of a connection test. Tests replace it. */
  protected connectionOptions(): ConnectionOptions {
    return { allowInsecureLocalhost: this.allowInsecureLocalhost };
  }

  /**
   * Runs one connection test. The same `attempt` again gets the same result, so a second click never makes a second
   * provider. `save` runs after the test. A cancel comes before it, or not at all.
   */
  private async testThenSave(
    attempt: string,
    test: (options: ConnectionOptions) => Promise<string[] | null>,
    save: (models: string[] | null) => Promise<string>,
  ): Promise<CustomProviderResult> {
    const running = this.connecting.get(attempt);
    if (running) return running.result;
    if (this.cancelled.delete(attempt)) return CANCELLED;
    const controller = new AbortController();
    const run = async (): Promise<CustomProviderResult> => {
      try {
        const models = await test({ ...this.connectionOptions(), signal: controller.signal });
        controller.signal.throwIfAborted();
        // From here the values go to Vault, so a cancel is too late.
        this.connecting.delete(attempt);
        const id = await this.oneAtATime(SAVE_CUSTOM_PROVIDER, () => save(models));
        return { status: "saved", id, vendors: await this.listVendors() };
      } catch (error) {
        if (controller.signal.aborted) return CANCELLED;
        if (!(error instanceof ConnectionProblem)) throw error;
        logEvent("info", "models.connection_failed", { userId: this.userId, reason: error.field });
        return { status: "failed", field: error.field, message: error.message };
      } finally {
        this.connecting.delete(attempt);
      }
    };
    const result = Promise.resolve().then(run);
    this.connecting.set(attempt, { controller, result });
    return result;
  }

  /** `true`: the test stopped, and it saved nothing. `false`: it is complete, or it did not start and now never will. */
  async cancelCustomProvider(attempt: string): Promise<boolean> {
    const running = this.connecting.get(attempt);
    if (running) {
      running.controller.abort();
      return true;
    }
    this.cancelled.add(attempt);
    if (this.cancelled.size > 50) this.cancelled.delete([...this.cancelled][0]!);
    return false;
  }

  private refuseUsedName(name: string, id?: string): void {
    const same = (r: CustomProviderRow) => r.id !== id && r.name.toLowerCase() === name.toLowerCase();
    if (this.db.select().from(schema.customProviders).all().some(same))
      throw new ConnectionProblem("name", "You already have a provider with this name.");
  }

  private customKey(name: string, baseUrl: string, value: string): SaveSecretInput {
    // `vendor` stays empty: an earlier version would use this key for the old provider `openai-compatible`.
    return { name, kind: "model-key", vendor: null, binding: providerBinding(baseUrl)!, value };
  }

  private newKeyName(): string {
    return `CUSTOM_${crypto.randomUUID().slice(0, 8).toUpperCase()}_API_KEY`;
  }

  /** Test a new provider, then save it with its key. A failed test saves nothing. */
  async addCustomProvider(raw: unknown): Promise<CustomProviderResult> {
    return rpc(() => {
      const input = AddCustomProviderInput.parse(raw);
      const id = `custom_${crypto.randomUUID().replaceAll("-", "").slice(-16)}`;
      let baseUrl = "";
      const check = () => {
        this.refuseUsedName(input.name);
        if (this.db.select().from(schema.customProviders).all().length >= MAX_CUSTOM_PROVIDERS)
          throw new HubConflictError(`You can add ${MAX_CUSTOM_PROVIDERS} providers of your own. Remove one first.`);
      };
      return this.testThenSave(
        input.attempt,
        (options) => {
          check();
          baseUrl = normalAddress(input.baseUrl);
          return testConnection(baseUrl, input.key, options);
        },
        async (models) => {
          // Before the key goes to Infisical.
          check();
          const keyName = this.newKeyName();
          await this.saveSecretImpl(this.customKey(keyName, baseUrl, input.key), () => {
            const nowMs = Date.now();
            this.db
              .insert(schema.customProviders)
              .values({
                id,
                name: input.name,
                baseUrl,
                keyName,
                models: (models ?? []).map((model): CustomModelRow => ({ id: model, enabled: false })),
                createdAt: nowMs,
                updatedAt: nowMs,
              })
              .run();
          });
          return id;
        },
      );
    });
  }

  /** Change the name, the address, or the key. A new address or key gets a test first. */
  async changeCustomProvider(id: string, raw: unknown): Promise<CustomProviderResult> {
    return rpc(() => {
      const input = ChangeCustomProviderInput.parse(raw);
      const running = this.connecting.get(input.attempt);
      if (running) return running.result;
      return this.oneAtATime(customProviderWork(id), () => this.changeCustomProviderImpl(id, input));
    });
  }

  private async changeCustomProviderImpl(id: string, input: ChangeCustomProviderInput): Promise<CustomProviderResult> {
    const row = this.customProvider(id);
    if (!row) throw codedError("not_found", "Provider not found");
    let baseUrl = row.baseUrl;
    return this.testThenSave(
      input.attempt,
      async (options) => {
        if (input.name) this.refuseUsedName(input.name, id);
        if (input.baseUrl) baseUrl = normalAddress(input.baseUrl);
        if (baseUrl === row.baseUrl && !input.key) return null;
        const sameHost = addressHost(baseUrl) === addressHost(row.baseUrl);
        const key = input.key ?? (sameHost ? await this.useSecret(row.keyName, baseUrl) : null);
        if (!key)
          throw new ConnectionProblem(
            "key",
            sameHost ? "Enter the key of this provider." : "This is a different server. Enter its key.",
          );
        return testConnection(baseUrl, key, options);
      },
      async (listed) => {
        if (input.name) this.refuseUsedName(input.name, id);
        const keyName = addressHost(baseUrl) === addressHost(row.baseUrl) ? row.keyName : this.newKeyName();
        const saveRow = () => {
          const saved = this.customProvider(id)!.models as CustomModelRow[];
          const known = new Set(saved.map((m) => m.id));
          const added = (listed ?? []).filter((m) => !known.has(m)).map((m) => ({ id: m, enabled: false }));
          this.db
            .update(schema.customProviders)
            .set({
              name: input.name ?? row.name,
              baseUrl,
              keyName,
              models: [...saved, ...added].slice(0, MAX_VENDOR_MODELS),
              updatedAt: Date.now(),
            })
            .where(eq(schema.customProviders.id, id))
            .run();
          if (baseUrl !== row.baseUrl) this.clearProviderProblem(id);
        };
        if (!input.key) this.ctx.storage.transactionSync(saveRow);
        else await this.saveSecretImpl(this.customKey(keyName, baseUrl, input.key), saveRow);
        if (keyName !== row.keyName) await this.deleteOldKey(row.keyName);
        return id;
      },
    );
  }

  /** The provider already uses its new key. If Infisical does not answer, the old key stays in the list of Vault. */
  private async deleteOldKey(name: string): Promise<void> {
    const old = (await this.listSecrets()).find((s) => s.name === name);
    if (!old) return;
    await this.deleteSecretImpl(old.id, !old.available).catch((error: unknown) => {
      logEvent("warn", "models.old_key_kept", { userId: this.userId, secretId: old.id, ...errorFields(error) });
    });
  }

  /** The switches, the Models that the User adds by ID, and the list of the provider. */
  private async updateCustomModels(id: CustomProviderId, raw: unknown): Promise<VendorEntry[]> {
    const input = UpdateVendorInput.parse(raw);
    const row = this.customProvider(id);
    if (!row) throw codedError("not_found", "Provider not found");
    if (input.baseUrl) throw new HubConflictError("Test the new address first.");
    let models: CustomModelRow[] = row.models as CustomModelRow[];
    if (input.refresh) {
      const key = await this.resolveModelKey(id, row.baseUrl);
      let listed: string[] | null;
      try {
        listed = await listProviderModels(row.baseUrl, key, this.connectionOptions());
      } catch (error) {
        logEvent("warn", "models.refresh_failed", { vendor: id, ...errorFields(error) });
        throw new HubConflictError(
          error instanceof ConnectionProblem
            ? error.message
            : "The provider model list is unavailable. Try again later.",
        );
      }
      if (!listed) throw new HubConflictError("This provider gives no model list. Add a model by its ID.");
      const current = this.customProvider(id);
      if (!current || current.updatedAt !== row.updatedAt)
        throw new HubConflictError("The provider changed. Try again.");
      const known = new Set(models.map((m) => m.id));
      models = [...models, ...listed.filter((m) => !known.has(m)).map((m) => ({ id: m, enabled: false }))];
    } else if (input.models) {
      const sent = input.models.map(({ id: model, enabled, effort }) => {
        const own = customModel({ vendor: "openai-compatible", model });
        const modelId = own?.provider === id ? CustomModelId.safeParse(own.model).data : undefined;
        if (!modelId) throw codedError("bad_request", "Invalid model ID");
        const levels = Effort.options.filter((e) => effort?.includes(e));
        return { id: modelId, enabled, ...(levels.length ? { effort: levels } : {}) };
      });
      models = [...new Map(sent.map((m) => [m.id, m])).values()];
    }
    this.db
      .update(schema.customProviders)
      .set({ models: models.slice(0, MAX_VENDOR_MODELS), updatedAt: Date.now() })
      .where(eq(schema.customProviders.id, id))
      .run();
    return this.listVendors();
  }

  /** The same rules as `removeVendorImpl`. The ID never comes back, so its favorites go too. */
  private async removeCustomProvider(id: CustomProviderId): Promise<VendorEntry[]> {
    const row = this.customProvider(id);
    if (!row) return this.listVendors();
    await this.refuseUsedVendor(id);
    const key = (await this.listSecrets()).find((s) => s.name === row.keyName);
    if (key) await this.deleteSecret(key.id, !key.available);
    await this.refuseUsedVendor(id);
    this.db.delete(schema.customProviders).where(eq(schema.customProviders.id, id)).run();
    const favorites = this.modelFavorites();
    const others = favorites.filter((model) => providerOf(model) !== id);
    if (others.length !== favorites.length) this.putSetting("modelFavorites", others);
    return this.listVendors();
  }

  /** The address of a provider (`providerOf`), and the Effort levels that the User gave to one of its Models. */
  async modelProvider(raw: unknown): Promise<{ baseUrl: string | null; effort: Effort[] }> {
    const ref = ModelRef.parse(raw);
    const custom = customModel(ref);
    if (!custom) {
      const row = this.db.select().from(schema.vendors).where(eq(schema.vendors.vendor, ref.vendor)).get();
      return { baseUrl: row?.baseUrl ?? null, effort: [] };
    }
    const row = this.customProvider(custom.provider);
    const model = (row?.models as CustomModelRow[] | undefined)?.find((m) => m.id === custom.model);
    return { baseUrl: row?.baseUrl ?? null, effort: model?.effort ?? [] };
  }

  private readonly agentAssignment = new AgentAssignmentGuard();

  async getModelSlots(check?: "agent-check"): Promise<ModelSlots> {
    if (check) this.agentAssignment.assertIdle();
    const value = this.getSetting<unknown>("modelSlots");
    return value ? ModelSlots.parse(value) : EMPTY_MODEL_SLOTS;
  }

  private writeModelSlots(slots: ModelSlots): void {
    this.putSetting("modelSlots", slots);
  }

  /** Replace global Model Slots. Each slot vendor needs a key (the Echo Model needs none). */
  async setModelSlots(raw: unknown, options: { echoModelId?: string } = {}): Promise<ModelSlots> {
    return rpc(() => this.setModelSlotsImpl(raw, options));
  }

  private async setModelSlotsImpl(raw: unknown, options: { echoModelId?: string } = {}): Promise<ModelSlots> {
    const slots = ModelSlots.parse(raw);
    for (const slot of [slots.main, slots.background, slots.backup]) {
      if (!slot) continue;
      if (options.echoModelId && slot.model.model === options.echoModelId) continue;
      const provider = providerOf(slot.model);
      if (!(await this.hasModelKey(provider))) throw new ModelKeyMissingError(provider);
    }
    const saved = await this.getModelSlots();
    await this.assertChatModels(slots, saved);
    await this.assertAdvancedModels(slots.advanced, saved.advanced);
    return this.agentAssignment.save(async () => {
      const current = await this.getModelSlots();
      const advanced = { ...current.advanced, ...slots.advanced };
      const next = withSavedComputer(Object.keys(advanced).length ? { ...slots, advanced } : slots, current);
      await assertAgentComputer(this.env.DB, this.userId, next, current);
      if (next.agent && !next.agentComputer && (next.agent !== current.agent || current.agentComputer)) {
        // Older apps use the computer of each Bot that inherits the global Main model.
        const bots = await this.env.DB.prepare("SELECT id FROM bots WHERE user_id=?1 AND deleting_at IS NULL")
          .bind(this.userId)
          .all<{ id: string }>();
        for (const { id } of bots.results) {
          const bot = await this.stub<BotAgent>(this.env.BotAgent, botAgentName(this.userId, id));
          await bot.assertInheritedAgent(next.agent);
        }
      }
      this.writeModelSlots(next);
      return next;
    });
  }

  /**
   * Refuse a Model that is not for chat as Main, Background, or Backup Model, also for one Bot. A
   * slot that keeps its Model from `saved` stays valid, so the User can change the other slots.
   */
  async assertChatModels(next: ChatSlots, saved: ChatSlots = {}): Promise<void> {
    return rpc(async () => {
      const changed = ModelSlot.options.flatMap((slot) => changedModel(next[slot], saved[slot]) ?? []);
      await this.assertModelType(changed, "chat");
    });
  }

  /**
   * Refuse an Advanced Model of the wrong type, of a provider that Duck Bot cannot call for the slot, or without a
   * BYOK Key. `BotAgent` uses the same check for one Bot. A slot that keeps its Model from `saved` stays valid.
   */
  async assertAdvancedModels(next: AdvancedModels = {}, saved: AdvancedModels = {}): Promise<void> {
    return rpc(async () => {
      for (const slot of AdvancedSlot.options) {
        const model = changedModel(next[slot], saved[slot]);
        if (!model) continue;
        await this.assertModelType([model], slot);
        if (!supportsAdvancedModel(slot, model))
          throw new HubConflictError(`Duck Bot cannot use a ${slot} model of this provider yet.`);
        if (!(await this.hasModelKey(model.vendor))) throw new ModelKeyMissingError(model.vendor);
      }
    });
  }

  private async assertModelType(models: ModelRef[], type: "chat" | AdvancedSlot): Promise<void> {
    if (!models.length) return;
    const catalog = await this.modelCatalog();
    const rows = this.db.select().from(schema.vendors).all();
    for (const ref of models) {
      const id = canonicalModelId(ref.vendor, ref.model);
      const listed = (rows.find((r) => r.vendor === ref.vendor)?.models as VendorEntry["models"] | undefined)?.find(
        (m) => canonicalModelId(ref.vendor, m.id) === id,
      );
      if (modelType(ref, catalog, listed?.type) !== type)
        throw new HubConflictError(
          `${ref.model} is not ${type === "image" ? "an" : "a"} ${type} model. Choose a different model.`,
        );
    }
  }

  /** The voices of a Speech Model. ElevenLabs gives its list only with the key of the User. */
  async speechVoices(raw: unknown): Promise<SpeechVoice[]> {
    return rpc(async () => {
      const ref = ModelRef.parse(raw);
      if (!supportsAdvancedModel("speech", ref)) return [];
      return listVoices(this.env, ref, (url) => this.resolveModelKey(ref.vendor, url)).catch((error: unknown) => {
        logEvent("warn", "models.voices_failed", { vendor: ref.vendor, ...errorFields(error) });
        throw new HubConflictError("The voices are not available. Try again later.");
      });
    });
  }

  /** The quality and the shapes of an Image Model. OpenRouter gives its list with the key of the User. */
  async pictureOptions(raw: unknown): Promise<PictureOptions> {
    return rpc(async () => {
      const ref = ModelRef.parse(raw);
      if (!supportsAdvancedModel("image", ref)) return { quality: [], shape: [] };
      const model = await pictureModel(this.env, ref, (url) => this.resolveModelKey(ref.vendor, url)).catch(
        (error: unknown) => {
          // The vendor does not have the Model, so it has no options.
          if (error instanceof PictureProblem) return null;
          logEvent("warn", "models.picture_options_failed", { vendor: ref.vendor, ...errorFields(error) });
          throw new HubConflictError("The options are not available. Try again later.");
        },
      );
      return { quality: model?.quality ?? [], shape: model?.shape ?? [] };
    });
  }

  private modelFavorites(): ModelFavorites {
    return ModelFavorites.parse(this.getSetting<unknown>("modelFavorites") ?? []);
  }

  async getModelFavorites(): Promise<ModelFavorites> {
    return this.modelFavorites();
  }

  async setModelFavorite(raw: unknown): Promise<ModelFavorites> {
    return rpc(async () => {
      const input = SetModelFavoriteInput.parse(raw);
      // No `await` between the read and the write: a star from another Surface must not get lost.
      const saved = this.modelFavorites();
      const next = withFavorite(saved, input);
      if (next.length > saved.length && next.length > MAX_MODEL_FAVORITES)
        throw new HubConflictError(`You can have ${MAX_MODEL_FAVORITES} favorites. Remove one first.`);
      if (next !== saved) this.putSetting("modelFavorites", next);
      return next;
    });
  }

  // ------------------------------------------------------------ onboarding

  private onboardingFacts(stored: StoredOnboarding, slots: ModelSlots) {
    const accounts = this.composioAccounts();
    const connected = (t: string) => accounts.some((a) => a.app === t && a.status === "connected");
    return {
      hasMainModel: slots.main !== null,
      hasModelKey: slots.main ? this.modelKeyRow(providerOf(slots.main.model), true) !== null : false,
      hasComposioKey: this.secretExists(COMPOSIO_KEY_NAME),
      googleConnected: connected("gmail") && connected("googlecalendar"),
      stored: stored.step,
      appsEnabled: true,
    };
  }

  /** M1 compatibility: true once a Model BYOK Key exists and Main Model is set. */
  async onboardingState(): Promise<{ hasModelKey: boolean; onboardingDone?: true }> {
    const slots = await this.getModelSlots();
    const stored = this.getSetting<StoredOnboarding>(ONBOARDING_KEY);
    return {
      hasModelKey: slots.main !== null && this.modelKeyRow(providerOf(slots.main.model), true) !== null,
      ...(stored?.step === "done" ? { onboardingDone: true } : {}),
    };
  }

  async getOnboarding(): Promise<OnboardingState> {
    const stored = this.getSetting<StoredOnboarding>(ONBOARDING_KEY) ?? NO_ONBOARDING;
    const slots = await this.getModelSlots();
    const step = onboardingStep(this.onboardingFacts(stored, slots));
    const pending = stored.secretRequestId ? await this.getSecretRequest(stored.secretRequestId) : null;
    const linkValid = stored.connectLink && stored.connectLinkExpiresAt && stored.connectLinkExpiresAt > Date.now();
    return {
      step,
      model: stored.model ?? slots.main?.model ?? null,
      secretRequestId:
        (step === "a3-enter-key" || step === "a5-composio-key") && pending?.status === "pending" ? pending.id : null,
      chips: onboardingChips(step, true),
      connectLink: step === "a6-google-sign-in" && linkValid ? stored.connectLink : null,
      connectLinkExpiresAt:
        step === "a6-google-sign-in" && linkValid ? new Date(stored.connectLinkExpiresAt!).toISOString() : null,
    };
  }

  /** Apply one onboarding action (server state machine; facts never come from the client). */
  async applyOnboarding(raw: unknown, botId: string): Promise<OnboardingState> {
    return rpc(() => this.applyOnboardingImpl(raw, botId));
  }

  private async applyOnboardingImpl(raw: unknown, botId: string): Promise<OnboardingState> {
    const action = OnboardingAction.parse(raw);
    const current = await this.getOnboarding();
    if (!canApplyOnboardingAction(current.step, action.action)) {
      throw new OnboardingTransitionError(`Cannot ${action.action} at ${current.step}`);
    }
    const stored = this.getSetting<StoredOnboarding>(ONBOARDING_KEY) ?? NO_ONBOARDING;
    switch (action.action) {
      case "choose-model": {
        const model: ModelRef = { vendor: action.vendor, model: action.model };
        await this.assertChatModels({ main: { model } });
        const workersAI = action.vendor === "workers-ai";
        // Older apps send the account ID here. Now the A3 card asks for it together with the token.
        if (workersAI && action.accountId) this.setWorkersAccount(action.accountId, action.model);
        const ready = !workersAI || this.hasWorkersAccount();
        // Without the account ID, Workers AI gets its vendor row when the User saves the card.
        if (ready) this.ensureVendor(action.vendor, null, [action.model]);
        if (ready && this.modelKeyRow(action.vendor)) {
          // The key already exists: set Main Model now (A3 is skipped).
          const slots = await this.getModelSlots();
          this.writeModelSlots({
            ...slots,
            main: { model, ...slotEffort(slots.main ? effortOf(slots.main) : "medium") },
          });
          this.putSetting(ONBOARDING_KEY, { ...stored, step: null, model, secretRequestId: null });
          break;
        }
        const request = await this.createSecretRequest(
          {
            name: MODEL_KEY_NAMES[action.vendor],
            kind: "model-key",
            vendor: action.vendor,
            binding: MODEL_KEY_BINDINGS[action.vendor],
            purpose: `Your ${VENDOR_LABELS[action.vendor]} key lets your Bot think. It goes straight into Vault.`,
          },
          botId,
        );
        this.putSetting(ONBOARDING_KEY, { ...stored, step: "a3-enter-key", model, secretRequestId: request.id });
        break;
      }
      case "connect-email-calendar": {
        if (this.secretExists(COMPOSIO_KEY_NAME)) {
          this.putSetting(ONBOARDING_KEY, { ...stored, step: "a6-google-sign-in", secretRequestId: null });
          break;
        }
        const host = new URL(this.env.COMPOSIO_API_URL || DEFAULT_COMPOSIO_API_URL).host;
        const request = await this.createSecretRequest(
          {
            name: COMPOSIO_KEY_NAME,
            kind: "composio-key",
            vendor: null,
            binding: { host, header: "x-api-key", scheme: "" },
            purpose: "Your Composio key connects Apps like Gmail and Google Calendar. It goes straight into Vault.",
          },
          botId,
        );
        this.putSetting(ONBOARDING_KEY, { ...stored, step: "a5-composio-key", secretRequestId: request.id });
        break;
      }
      case "google-sign-in": {
        await this.refreshApps().catch(() => undefined);
        const apps = this.composioAccounts();
        const next = ["gmail", "googlecalendar"].find(
          (t) => !apps.some((a) => a.app === t && a.status === "connected"),
        );
        if (next) {
          const link = await this.connectApp(next);
          this.putSetting(ONBOARDING_KEY, {
            ...stored,
            step: "a6-google-sign-in",
            connectLink: link.redirectUrl,
            connectLinkExpiresAt: new Date(link.expiresAt).getTime(),
          });
        }
        break;
      }
      case "skip":
        this.putSetting(ONBOARDING_KEY, { ...stored, step: "done", secretRequestId: null });
        break;
    }
    return this.getOnboarding();
  }

  // ------------------------------------------------------------------ Desk

  private toDeskItem(row: typeof schema.deskItems.$inferSelect): DeskItem {
    return {
      id: row.id,
      type: row.type,
      botId: row.botId,
      refId: row.refId,
      title: row.title,
      body: row.body,
      state: row.state,
      meta: (row.meta as Record<string, string> | null) ?? {},
      createdAt: new Date(row.createdAt).toISOString(),
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  }

  /**
   * Desk write API (upsert by `(type, refId)`). The harness writes Approval and Secret request
   * items; the Proactivity component writes Routine, Missed Run, Dreaming, and usage items.
   * A new item notifies once, as the selected card says: Web Push, Android push, and a WS event that
   * Surfaces turn into a toast. The Desktop app reads Desk for its alerts.
   */
  async putDeskItem(raw: unknown): Promise<DeskItem> {
    return rpc(() => this.putDeskItemImpl(raw));
  }

  private async putDeskItemImpl(raw: unknown): Promise<DeskItem> {
    const { notify: wanted = true, ...input } = PutDeskItemInput.parse(raw);
    // An item from the quiet hours stays without a notification, so nothing comes as a group after them.
    const notify = wanted && !this.isQuietNow();
    this.refuseDeletedBot(input.botId);
    const nowMs = Date.now();
    const existing = this.db
      .select()
      .from(schema.deskItems)
      .where(and(eq(schema.deskItems.type, input.type), eq(schema.deskItems.refId, input.refId)))
      .get();
    // Each notification reads it (`deskNotification`). The first call decides. But a Thread has one item for all its
    // replies, so the first reply that the User did not see can still notify.
    const wasQuiet = !!(existing?.meta as Record<string, string> | null | undefined)?.["quiet"];
    const firstUnseen = wasQuiet && notify && input.type === "channel-reply";
    const quiet = existing ? wasQuiet && !firstUnseen : !notify;
    const meta = quiet ? { ...input.meta, quiet: "1" } : input.meta;
    if (existing) {
      this.db
        .update(schema.deskItems)
        .set({ title: input.title, body: input.body, state: input.state, meta, updatedAt: nowMs })
        .where(eq(schema.deskItems.id, existing.id))
        .run();
    } else {
      this.db
        .insert(schema.deskItems)
        .values({ id: `desk_${crypto.randomUUID()}`, ...input, meta, createdAt: nowMs, updatedAt: nowMs })
        .run();
    }
    const row = this.db
      .select()
      .from(schema.deskItems)
      .where(and(eq(schema.deskItems.type, input.type), eq(schema.deskItems.refId, input.refId)))
      .get()!;
    const item = this.toDeskItem(row);
    const isNew = row.notifiedAt === null && (deskItemNotifies(item) || deskSectionFor(item) === "done-while-away");
    if (isNew || firstUnseen) {
      this.db.update(schema.deskItems).set({ notifiedAt: nowMs }).where(eq(schema.deskItems.id, row.id)).run();
      this.ctx.waitUntil(
        (notify ? this.notify(item) : this.broadcastDesk(item.botId, { deskItemId: item.id, kind: null })).catch(
          (error: unknown) => logEvent("warn", "notify.failed", errorFields(error)),
        ),
      );
    }
    return item;
  }

  private resolveDeskItemByRef(type: DeskItem["type"], refId: string, state: "resolved" | "expired"): void {
    this.db
      .update(schema.deskItems)
      .set({ state, updatedAt: Date.now() })
      .where(and(eq(schema.deskItems.type, type), eq(schema.deskItems.refId, refId)))
      .run();
  }

  async setDeskItemState(type: DeskItem["type"], refId: string, state: DeskItem["state"]): Promise<void> {
    if (state === "open") return;
    const row = this.db
      .select()
      .from(schema.deskItems)
      .where(and(eq(schema.deskItems.type, type), eq(schema.deskItems.refId, refId)))
      .get();
    // A repeated call must not move the item to the top of Desk again.
    if (!row || row.state === state) return;
    this.resolveDeskItemByRef(type, refId, state);
    this.ctx.waitUntil(this.broadcastDesk(row.botId, { deskItemId: row.id, kind: null }).catch(() => undefined));
  }

  /** Bind before the read so that an item cannot fall between the check and the subscription. */
  async listDesk(raw: unknown = {}, desktopSession?: string, deskConnection?: string): Promise<DeskView> {
    return rpc(async () => {
      const live =
        desktopSession && deskConnection
          ? await this.relay()
              .watchDesk(deskConnection, desktopSession)
              .catch(() => false)
          : false;
      const view = await this.listDeskImpl(raw);
      if (desktopSession === undefined) return view;
      const { tests, next } = askedByDesktop(this.openDesktops(), desktopSession, Date.now(), live);
      if (next) this.putSetting(OPEN_DESKTOPS_KEY, next);
      return { ...view, ...(live ? { live } : {}), ...(tests.length ? { tests } : {}) };
    });
  }

  private async liveDesktops() {
    return this.relay().deskSessions();
  }

  private openDesktops(): OpenDesktops {
    return this.getSetting<OpenDesktops>(OPEN_DESKTOPS_KEY) ?? {};
  }

  private async listDeskImpl(raw: unknown = {}): Promise<DeskView> {
    const filter = DeskFilter.parse(raw);
    const rows = this.db
      .select()
      .from(schema.deskItems)
      .where(isNull(schema.deskItems.dismissedAt))
      .all()
      .map((r) => this.toDeskItem(r))
      .filter((i) => (!filter.bot || i.botId === filter.bot) && (!filter.type || i.type === filter.type))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const needsYou = rows.filter((i) => i.state === "open" && deskSectionFor(i) === "needs-you");
    const doneWhileAway = rows.filter((i) => !needsYou.includes(i)).slice(0, 100);
    return { needsYou, doneWhileAway };
  }

  /** `id` of the item, or of its Approval: a Task links to the Approval. Also an item that the User closed. */
  async getDeskItem(id: string): Promise<DeskItem | null> {
    const row = this.db
      .select()
      .from(schema.deskItems)
      .where(
        or(eq(schema.deskItems.id, id), and(eq(schema.deskItems.type, "approval"), eq(schema.deskItems.refId, id))),
      )
      .get();
    return row ? this.toDeskItem(row) : null;
  }

  /** `Got it`: hide one item. `Needs you` items leave only when they are answered. */
  async dismissDeskItem(id: string): Promise<boolean> {
    return rpc(async () => {
      const row = this.db.select().from(schema.deskItems).where(eq(schema.deskItems.id, id)).get();
      if (!row) throw new Error("[not_found] Not found");
      const item = this.toDeskItem(row);
      if (item.state === "open" && deskSectionFor(item) === "needs-you" && item.type !== "usage-warning") {
        throw new Error("[conflict] Answer this item first");
      }
      this.db
        .update(schema.deskItems)
        .set({ dismissedAt: Date.now(), state: item.state === "open" ? "resolved" : item.state })
        .where(eq(schema.deskItems.id, id))
        .run();
      return true;
    });
  }

  // --------------------------------------------------------- Notifications

  private notificationSettings(): NotificationSettings {
    return NotificationSettings.parse(this.getSetting<unknown>("notifications") ?? {});
  }

  /** The one check of the quiet hours, in the saved Time zone of the User. */
  private isQuietNow(): boolean {
    const timezone = this.getSetting<string>("timezone") ?? "UTC";
    return isInQuietHours(new Date(), timezone, this.notificationSettings().quietHours);
  }

  /** With `quietNow`: a Desktop asks before each of its alerts. */
  async getNotificationSettings(): Promise<NotificationSettings> {
    return { ...this.notificationSettings(), quietNow: this.isQuietNow() };
  }

  async updateNotificationSettings(raw: unknown): Promise<NotificationSettings> {
    return rpc(async () => {
      const input = UpdateNotificationSettingsInput.parse(raw);
      this.putSetting("notifications", changeNotificationSettings(this.notificationSettings(), input));
      return this.getNotificationSettings();
    });
  }

  async vapidPublicKey(): Promise<string | null> {
    return resolveVapidKeys(this.env)?.publicKey ?? null;
  }

  async savePushSubscription(raw: unknown, sessionId: string): Promise<DeviceSaved> {
    return rpc(async () => this.saveDevice(PushSubscriptionInput.parse(raw), sessionId));
  }

  /**
   * One session is one device with one record. A new address, a new session, or a start of the app does not change the
   * switch: an off device stays off (#232).
   */
  private saveDevice(
    input: Pick<PushSubscriptionInput, "surface" | "endpoint" | "enabled" | "changed"> & { keys: unknown },
    sessionId: string,
  ): DeviceSaved {
    const { pushSubscriptions: devices } = schema;
    const same = or(eq(devices.endpoint, input.endpoint), eq(devices.sessionId, sessionId));
    const saved = this.db.select().from(devices).where(same).all();
    const known = saved.find((d) => d.sessionId === sessionId) ?? saved[0];
    // The same token again after its removal is the switch of an earlier app: off, then on.
    const changed = input.changed || known?.endpoint === REMOVED + input.endpoint;
    const enabled = (changed ? undefined : known?.enabled) ?? input.enabled ?? true;
    this.db.delete(devices).where(same).run();
    this.db
      .insert(devices)
      .values({
        id: known?.id ?? `push_${crypto.randomUUID()}`,
        surface: input.surface,
        endpoint: input.endpoint,
        keys: input.keys,
        sessionId,
        enabled,
        createdAt: known?.createdAt ?? Date.now(),
      })
      .run();
    return { ok: true, enabled };
  }

  /** What a device says about itself: a Desktop, which has no push address, and a browser or a phone without one. */
  async reportDevice(raw: unknown, sessionId: string): Promise<ReportDeviceResult> {
    return rpc(async () => {
      const { surface, state, changed, enabled: last } = ReportDeviceInput.parse(raw);
      const { pushSubscriptions: devices } = schema;
      const mine = eq(devices.sessionId, sessionId);
      const known = this.db.select().from(devices).where(mine).get();
      const blocked = state === "blocked";
      // Without an address, another device could turn it on and it gets nothing. A Desktop needs none.
      const endpoint = known && !known.endpoint.startsWith(REMOVED) ? known.endpoint : NO_ADDRESS + sessionId;
      const noAddress = surface !== "desktop" && endpoint.startsWith(NO_ADDRESS);
      if (state === "unregistered" || (noAddress && !blocked)) {
        this.db.delete(devices).where(mine).run();
        return { state: "unregistered" };
      }
      if (known) {
        const enabled = changed && !blocked ? state === "on" : known.enabled;
        this.db.update(devices).set({ enabled, blocked, endpoint }).where(mine).run();
        return { state: blocked ? state : enabled ? "on" : "off" };
      }
      this.db
        .insert(devices)
        .values({
          id: `push_${crypto.randomUUID()}`,
          surface,
          endpoint,
          keys: null,
          sessionId,
          enabled: blocked ? (last ?? true) : state === "on",
          blocked,
          createdAt: Date.now(),
        })
        .run();
      return { state };
    });
  }

  /** The list in Settings, without a push address. The Worker adds the names and removes the session IDs. */
  async notificationDevices(): Promise<SavedDevice[]> {
    return (await this.pushDevices()).map(({ id, surface, endpoint, sessionId, enabled, blocked }) => ({
      id,
      app: surface === "mobile" ? (endpoint.startsWith("fcm:ios:") ? "ios" : "android") : surface,
      sessionId,
      state: blocked ? "blocked" : enabled ? "on" : "off",
    }));
  }

  /** Turn one device on or off from any device of the User. */
  async switchDevice(id: string, enabled: boolean): Promise<{ ok: true }> {
    return rpc(async () => {
      const device = (await this.pushDevices()).find((d) => d.id === id);
      if (!device) throw new Error("[not_found] This device is not in the list any more");
      if (device.blocked) throw new Error("[conflict] This device blocks notifications. Allow them on that device.");
      this.db.update(schema.pushSubscriptions).set({ enabled }).where(eq(schema.pushSubscriptions.id, id)).run();
      return { ok: true as const };
    });
  }

  async removePushSubscription(endpoint: string): Promise<{ ok: true }> {
    this.db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.endpoint, endpoint)).run();
    return { ok: true };
  }

  /** Store a mobile device token. Only Android devices receive FCM messages. */
  async registerDevice(raw: unknown, sessionId: string): Promise<DeviceSaved> {
    return rpc(async () => {
      const { platform, token, enabled, changed } = RegisterDeviceInput.parse(raw);
      const endpoint = `fcm:${platform}:${token}`;
      return this.saveDevice({ surface: "mobile", endpoint, keys: null, enabled, changed }, sessionId);
    });
  }

  async removeDevice(token: string): Promise<DeviceRemoved> {
    const { pushSubscriptions: devices } = schema;
    let enabled: boolean | undefined;
    for (const platform of ["android", "ios"]) {
      const endpoint = `fcm:${platform}:${token}`;
      const known = this.db.select().from(devices).where(eq(devices.endpoint, endpoint)).get();
      if (!known) continue;
      enabled = known.enabled;
      this.db
        .delete(devices)
        .where(or(eq(devices.endpoint, endpoint), eq(devices.endpoint, REMOVED + endpoint)))
        .run();
      if (!enabled && known.sessionId)
        this.db
          .insert(devices)
          .values({ ...known, endpoint: REMOVED + endpoint })
          .run();
    }
    return { ok: true, enabled };
  }

  private async botRef(botId: string): Promise<{ name: string; slug: string }> {
    try {
      const row = await this.env.DB.prepare(
        "SELECT name, slug FROM bots WHERE id = ?1 AND user_id = ?2 AND deleting_at IS NULL",
      )
        .bind(botId, this.userId)
        .first<{ name: string; slug: string }>();
      if (row) return row;
    } catch {
      // D1 unavailable: fall back to a neutral name.
    }
    return { name: "Your Bot", slug: "chief-of-staff" };
  }

  /** Tell the Bot's open sockets (toast; the Desktop app reads Desk). */
  private async broadcastDesk(
    botId: string,
    value: { deskItemId: string; kind: string | null; title?: string; body?: string; openOnly?: boolean },
  ) {
    if (this.accountDeletion.stopped) return;
    const stub = (await agentStub(
      this.env.BotAgent as unknown as DurableObjectNamespace<Agent<HarnessEnv>>,
      `${this.userId}:${botId}`,
    )) as unknown as Pick<BotAgent, "broadcastDeskEvent">;
    await stub.broadcastDeskEvent(value);
  }

  /**
   * The devices that are still logged in. D1 decides at each notification, so each way to end a session counts, and no
   * step after a log out can fail. The records of the other devices go away.
   */
  private async pushDevices(): Promise<Array<typeof schema.pushSubscriptions.$inferSelect>> {
    const saved = this.db.select().from(schema.pushSubscriptions).all();
    if (saved.length === 0) return [];
    // Also a session that expired. The phone keeps its notifications until it opens the app and sees the sign-in page.
    const { results } = await this.env.DB.prepare(
      "SELECT id, app, user_agent, created_at FROM session WHERE user_id = ?1",
    )
      .bind(this.userId)
      .all<{ id: string; app: string | null; user_agent: string | null; created_at: number }>();
    const sessions = new Set(results.map((s) => s.id));
    // A record from before #226 has no session. Each app saves it again at its start, with the session. Until then, its
    // owner can be each sign-in from before the record or from before #226 (no app), if it has no record itself.
    const saves = new Set(saved.map((d) => d.sessionId));
    const free = results.filter((s) => !saves.has(s.id));
    const isBrowser = (userAgent: string | null) => !!userAgent?.startsWith("Mozilla/");
    const canOwn = (device: (typeof saved)[number]) =>
      free.some((s) =>
        device.surface === "mobile"
          ? s.app === null
            ? !isBrowser(s.user_agent)
            : (s.app === "android" || s.app === "ios") && s.created_at <= device.createdAt
          : s.app === null && (isBrowser(s.user_agent) || !s.user_agent),
      );
    const stays = (d: (typeof saved)[number]) => (d.sessionId ? sessions.has(d.sessionId) : canOwn(d));
    const live = saved.filter((d) => stays(d) && !d.endpoint.startsWith(REMOVED));
    const ended = saved.filter((d) => !stays(d));
    for (const { id, sessionId } of ended)
      this.db
        .delete(schema.pushSubscriptions)
        // A new sign-in can save the same device while D1 answers.
        .where(
          and(
            eq(schema.pushSubscriptions.id, id),
            sessionId ? eq(schema.pushSubscriptions.sessionId, sessionId) : isNull(schema.pushSubscriptions.sessionId),
          ),
        )
        .run();
    return live;
  }

  /** The devices that are on: each send to devices asks here. A Desktop is in the list, but `pushTo` skips it. */
  private async devicesOn() {
    if (this.accountDeletion.stopped) return [];
    return (await this.pushDevices()).filter((d) => d.enabled && !d.blocked);
  }

  /** The push service does not know this address any more. The device can have a new one already. */
  private forgetDevice({ id, endpoint }: { id: string; endpoint: string }) {
    const { pushSubscriptions: devices } = schema;
    this.db
      .delete(devices)
      .where(and(eq(devices.id, id), eq(devices.endpoint, endpoint)))
      .run();
  }

  private async hintDesktop(id: string, kind: string) {
    if (!this.accountDeletion.stopped) await this.relay().sendDesk(id, kind);
  }

  private async notify(item: DeskItem): Promise<void> {
    this.ctx.waitUntil(this.hintDesktop(item.id, item.type).catch(() => undefined));
    const settings = this.notificationSettings();
    const bot = await this.botRef(item.botId);
    const toast = deskToast(item, settings, bot.name);
    await this.broadcastDesk(item.botId, {
      deskItemId: item.id,
      openOnly: item.type === "approval" && !notificationApproval(item, bot.slug).approval,
      ...(toast ?? { kind: null }),
    }).catch(() => undefined);
    const push = deskNotification(item, settings, bot.name);
    if (!push) return;
    const payload: PushPayload = {
      ...push,
      url: `/desk?item=${item.id}`,
      deskItemId: item.id,
      ...notificationApproval(item, item.botId),
    };
    // This item notifies only one time, so a short failure of D1 must not lose the push.
    const on = await this.devicesOn().catch(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return this.devicesOn();
    });
    await this.pushTo(on, payload, item.type === "approval" ? item : undefined);
  }

  /**
   * The one send path to phones and browsers. The result is the number of devices whose push service took it. Quiet
   * hours stop each kind here, also the `Run started` of a server. Only a test arrives in them.
   */
  private async pushTo(
    on: Awaited<ReturnType<UserHub["devicesOn"]>>,
    payload: PushPayload,
    approval?: DeskItem,
  ): Promise<number> {
    const { kind } = payload;
    if (kind !== "test" && this.isQuietNow()) return 0;
    const started = Date.now();
    let timedOut = false;
    let sent = 0;
    const done = (device: (typeof on)[number], outcome: PushOutcome) => {
      if (outcome === "gone") this.forgetDevice(device);
      if (outcome === "sent") sent++;
      logEvent("info", "push.sent", { kind, outcome });
    };
    // An answer can arrive while the push service credentials are prepared.
    const deadline = approval
      ? () => {
          const row = this.db
            .select({ state: schema.deskItems.state })
            .from(schema.deskItems)
            .where(eq(schema.deskItems.id, approval.id))
            .get();
          if (row?.state !== "open") return 0;
          const end = approval.meta["expiresAt"];
          return end ? Date.parse(end) : Date.parse(approval.meta["waitingSince"] ?? approval.createdAt) + 86400000;
        }
      : undefined;
    const phones = async () => {
      const auth = androidCredentials(this.env);
      const devices = on.filter((d) => d.surface === "mobile");
      for (const { id, outcome } of auth ? await sendAndroidPush(auth, devices, payload, fetch, deadline) : []) {
        const device = devices.find((d) => d.id === id);
        if (device) done(device, outcome);
      }
    };
    const vapid = resolveVapidKeys(this.env);
    const browser = async (device: (typeof on)[number]) => {
      const keys = device.keys as { p256dh: string; auth: string } | null;
      if (!vapid || !keys) return;
      done(
        device,
        await sendWebPush({ endpoint: device.endpoint, keys }, payload, vapid, fetch, deadline).catch(
          (error: unknown) => {
            // The only abort signal here is the Web Push timeout. Keep no endpoint or error text.
            if (error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError"))
              timedOut = true;
            return "failed" as const;
          },
        ),
      );
    };
    await Promise.all([phones(), ...on.filter((d) => d.surface === "web").map(browser)]);
    if (sent || timedOut) this.ctx.waitUntil(measureService(this.env.DB, "Notifications", started));
    return sent;
  }

  /** `Send a test`: one notification to each device that is on, also in the quiet hours. The Worker limits it. */
  async sendTestNotification(): Promise<TestNotificationResult> {
    return rpc(async () => {
      if (notificationChoice(this.notificationSettings()) === "nothing")
        throw new Error("[conflict] Notifications are off. Select what to hear about first.");
      const on = await this.devicesOn();
      const desktops = on.filter((d) => d.surface === "desktop").map((d) => d.sessionId);
      const live = desktops.length ? await this.liveDesktops().catch(() => []) : [];
      const id = `test_${crypto.randomUUID()}`;
      const open = testForDesktops(this.openDesktops(), desktops, id, Date.now(), live);
      this.putSetting(OPEN_DESKTOPS_KEY, open.next);
      if (live.length) await this.hintDesktop(id, "test").catch(() => undefined);
      const sent = await this.pushTo(on, { kind: "test", ...TEST_NOTIFICATION, url: "/desk" });
      return {
        sent: sent + open.count,
        closed: desktops.length - open.count,
        failed: on.length - desktops.length - sent,
      };
    });
  }

  // ----------------------------------------------------------------- Usage

  private ringLoad?: Promise<void>;
  private readonly duringLoad = new Map<string, BotRuns>();

  /** A day change needs no Bot. A Run that starts today sends its full count. */
  private ringSummary(): RingSummary | null {
    const saved = this.getSetting<RingSummary>("usageRing");
    const timezone = this.getSetting<string>("timezone") ?? "UTC";
    if (!saved || saved.timezone !== timezone) return null;
    const day = localDayKey(Date.now(), timezone);
    if (saved.day === day) return saved;
    const empty = { timezone, day, runs: [] };
    this.putSetting("usageRing", empty);
    return empty;
  }

  async recordRingRuns(row: BotRuns, timezone: string): Promise<void> {
    if (this.deletions.has(row.botId) || this.removedObjects().some((o) => o.kind === "bot" && o.id === row.botId))
      return;
    const saved = this.ringSummary();
    if (!saved) {
      if (this.ringLoad && timezone === (this.getSetting<string>("timezone") ?? "UTC"))
        this.duringLoad.set(row.botId, row);
      return;
    }
    if (saved.timezone !== timezone || saved.day !== row.day) return;
    const runs = saved.runs.filter((r) => r.botId !== row.botId);
    if (row.runs) runs.push(row);
    this.putSetting("usageRing", { ...saved, runs });
  }

  /** Only an account from an earlier version needs this first read. Concurrent Sidebars share it. */
  async ringRuns(): Promise<BotRuns[]> {
    const saved = this.ringSummary();
    if (saved) return saved.runs.filter((row) => !this.deletions.has(row.botId));
    this.ringLoad ??= this.loadRing().finally(() => {
      delete this.ringLoad;
      this.duringLoad.clear();
    });
    await this.ringLoad;
    return this.ringRuns();
  }

  private async loadRing() {
    const timezone = await this.getTimezone();
    const day = localDayKey(Date.now(), timezone);
    const bots = await this.env.DB.prepare("SELECT id FROM bots WHERE user_id=?1 AND deleting_at IS NULL")
      .bind(this.userId)
      .all<{ id: string }>();
    const rows = await Promise.all(
      bots.results.map(async ({ id }) => {
        const bot = await this.stub<BotAgent>(this.env.BotAgent, botAgentName(this.userId, id));
        return (await bot.usage([day], timezone)).runs;
      }),
    );
    if (this.ringSummary() || timezone !== (this.getSetting<string>("timezone") ?? "UTC")) return;
    const counts = new Map(rows.flat().map((row) => [row.botId, row]));
    for (const [id, row] of this.duringLoad) counts.set(id, row);
    const removed = new Set(
      this.removedObjects()
        .filter((o) => o.kind === "bot")
        .map((o) => o.id),
    );
    const runs = [...counts.values()].filter((row) => row.day === day && row.runs && !removed.has(row.botId));
    this.putSetting("usageRing", { timezone, day, runs });
  }

  /** Part 2 of Usage (ADR 0009). M3 Desktops write snapshots through `recordCodingAgentSnapshot`. */
  async codingAgentUsage(): Promise<CodingAgentUsageSnapshot[]> {
    // After the year 9999, the text is not a `Timestamp`, and the client refuses the full answer.
    const reset = (ms: number | null) => (ms === null || ms > 253_402_300_799_999 ? null : new Date(ms).toISOString());
    return this.db
      .select()
      .from(schema.codingAgentUsage)
      .all()
      .map((r) => ({
        desktopId: r.desktopId,
        agent: r.agent,
        fiveHourPercent: r.fiveHourPercent,
        sevenDayPercent: r.sevenDayPercent,
        fiveHourResetsAt: reset(r.fiveHourResetsAt),
        sevenDayResetsAt: reset(r.sevenDayResetsAt),
        checkedAt: new Date(r.checkedAt).toISOString(),
      }));
  }

  /** M3 seam (Bridge): store one snapshot of official vendor limits. Numbers and reset times only. */
  async recordCodingAgentSnapshot(snapshot: CodingAgentUsageSnapshot): Promise<void> {
    const previous = this.db
      .select()
      .from(schema.codingAgentUsage)
      .where(
        and(
          eq(schema.codingAgentUsage.desktopId, snapshot.desktopId),
          eq(schema.codingAgentUsage.agent, snapshot.agent),
        ),
      )
      .get();
    if (previous && previous.checkedAt >= Date.parse(snapshot.checkedAt)) return;
    const row = {
      desktopId: snapshot.desktopId,
      agent: snapshot.agent,
      fiveHourPercent: snapshot.fiveHourPercent === null ? null : Math.floor(snapshot.fiveHourPercent),
      sevenDayPercent: snapshot.sevenDayPercent === null ? null : Math.floor(snapshot.sevenDayPercent),
      fiveHourResetsAt: snapshot.fiveHourResetsAt ? Date.parse(snapshot.fiveHourResetsAt) : null,
      sevenDayResetsAt: snapshot.sevenDayResetsAt ? Date.parse(snapshot.sevenDayResetsAt) : null,
      checkedAt: Date.parse(snapshot.checkedAt),
    };
    this.db
      .insert(schema.codingAgentUsage)
      .values(row)
      .onConflictDoUpdate({
        target: [schema.codingAgentUsage.desktopId, schema.codingAgentUsage.agent],
        set: row,
      })
      .run();
    await this.warnOfLimits(snapshot);
  }

  /** One Desk card for each limit that reached its level, until it resets (`limitWarnings`). */
  private async warnOfLimits(snapshot: CodingAgentUsageSnapshot): Promise<void> {
    const { fiveHourWarning, weeklyWarning } = await this.getNotificationSettings();
    const check = () => {
      const given = this.getSetting<LimitWarning[]>(LIMIT_WARNINGS_KEY) ?? [];
      return limitWarnings(snapshot, { fiveHour: fiveHourWarning, weekly: weeklyWarning }, given, Date.now());
    };
    const first = check();
    if (first.due.length === 0) return this.putSetting(LIMIT_WARNINGS_KEY, first.warnings);
    const chief = await this.env.DB.prepare(
      "SELECT id FROM bots WHERE user_id = ?1 AND role = 'chief-of-staff' LIMIT 1",
    )
      .bind(this.userId)
      .first<{ id: string }>();
    if (!chief) return;
    // Look again: another computer can report the same limit during the read.
    const { warnings, due } = check();
    this.putSetting(LIMIT_WARNINGS_KEY, warnings);
    for (const { limit, left } of due) {
      await this.putDeskItemImpl({
        type: "usage-warning",
        botId: chief.id,
        refId: `agent_usage_${crypto.randomUUID()}`,
        title: `${CODING_AGENT_LABELS[snapshot.agent]} limit is low`,
        body: `${left}% left of the ${limit === "fiveHour" ? "5-hour" : "weekly"} limit.`,
        meta: { source: "coding-agent", checkedAt: snapshot.checkedAt },
      });
    }
  }

  // ------------------------------------------------------- Apps (Composio)

  private composioClient(apiKey: string): ComposioClient {
    return new ComposioClient({ apiKey, baseUrl: this.env.COMPOSIO_API_URL || DEFAULT_COMPOSIO_API_URL });
  }

  private async composio(): Promise<ComposioClient> {
    const apiKey = await this.internalSecret(COMPOSIO_KEY_NAME);
    if (!apiKey) throw new AppsNotConfiguredError();
    return this.composioClient(apiKey);
  }

  /** Before the key goes into the Vault. The errors never have the key or the text of Composio. */
  private async testComposioKey(apiKey: string): Promise<void> {
    const client = this.composioClient(apiKey);
    const accepted = await client.acceptsKey().catch(() => null);
    if (accepted) return;
    logEvent("info", "apps.key_not_saved", {
      userId: this.userId,
      reason: accepted === null ? "no-answer" : "refused",
    });
    throw codedError(
      "bad_request",
      accepted === null
        ? "Composio did not answer, so the key is not saved. Try again."
        : "Composio did not accept this key. Copy it again.",
    );
  }

  async appsConfigured(): Promise<boolean> {
    return this.secretExists(COMPOSIO_KEY_NAME);
  }

  private async composioSession(
    client: ComposioClient,
    config: ComposioSessionConfig,
    accounts: SessionAccounts | null,
    fresh = false,
  ): Promise<string> {
    const key = `composio:session:${await sessionConfigHash(this.userId, config, accounts)}`;
    const cached = fresh ? null : this.getSetting<string>(key);
    if (cached) return cached;
    const id = await client.createSession(this.userId, config, accounts);
    this.putSetting(key, id);
    return id;
  }

  private async withSession<T>(
    config: ComposioSessionConfig,
    accounts: SessionAccounts | null,
    fn: (c: ComposioClient, s: string) => Promise<T>,
  ): Promise<T> {
    const client = await this.composio();
    try {
      return await fn(client, await this.composioSession(client, config, accounts));
    } catch (error) {
      // An expired session id: create a new one once.
      if ((error as { status?: number }).status === 404)
        return fn(client, await this.composioSession(client, config, accounts, true));
      throw error;
    }
  }

  /** The oldest is first. One of them can be a sign-in that did not finish (`isAppAccount`). */
  private composioAccounts(app?: string): AppAccountRow[] {
    const { appAccounts } = schema;
    const mine = and(eq(appAccounts.path, "composio"), app === undefined ? undefined : eq(appAccounts.app, app));
    return this.db.select().from(appAccounts).where(mine).orderBy(appAccounts.createdAt).all();
  }

  /** The finished accounts of an App, through Composio and MCP together. The oldest is first. */
  private accountsOf(app: string): AppAccountRow[] {
    const { appAccounts } = schema;
    const rows = this.db.select().from(appAccounts).where(eq(appAccounts.app, app)).orderBy(appAccounts.createdAt);
    return rows.all().filter(isAppAccount);
  }

  /** The account that Bots use without a choice of the User, else the oldest one. */
  private firstAccount(rows: AppAccountRow[]): AppAccountRow | undefined {
    const accounts = rows.filter(isAppAccount);
    return accounts.find((a) => a.onForBots) ?? accounts[0] ?? rows[0];
  }

  /** Composio and MCP accounts together. A sign-in that did not finish does not count, so nothing holds a place. */
  private hasRoom(app: string): boolean {
    return this.accountsOf(app).length < MAX_APP_ACCOUNTS;
  }

  private requireRoom(app: string): void {
    if (!this.hasRoom(app)) throw new HubConflictError(appAccountLimitText(appName(app)));
  }

  /** The accounts that a Bot can use, also one that needs a sign-in. They come from the App Accounts of this User only. */
  private accountsOfBot({ toolkits, accountChoices }: AppAccess): AppAccountRow[] {
    const allowed = toolkits && new Set(toolkits.map((t) => t.toLowerCase()));
    return this.composioAccounts().filter(
      (a) => isAppAccount(a) && isAccountOn(a, accountChoices) && (!allowed || allowed.has(a.app)),
    );
  }

  /**
   * The accounts of one App that this Bot can use, through Composio and MCP together. `target`: the slug of a
   * Composio tool, an MCP server, or the App. Null: not an App of the catalog, or no account of it is on for the Bot.
   * An account that needs a sign-in counts, so that no call goes to a different one.
   */
  async appAccountsOfBot(target: AppTarget, bot: BotAppSettings): Promise<BotApp | null> {
    const { appAccounts, mcpServers } = schema;
    const rows = this.db.select().from(appAccounts).orderBy(appAccounts.createdAt).all().filter(isAppAccount);
    const usable = rows.flatMap((row): Array<BotAppAccount & { app: string; serverId: string | null }> => {
      const { id, app, path, name, identity, connectedAt, createdAt, mcpServerId: serverId } = row;
      const account = { id, app, path, name, identity, connectedAt, createdAt, serverId };
      if (path === "composio") {
        if (bot.disabledApps.includes(app) || !isAccountOn(row, bot.appAccountChoices)) return [];
        return [{ ...account, status: row.status ?? "error" }];
      }
      const server = serverId && this.db.select().from(mcpServers).where(eq(mcpServers.id, serverId)).get();
      if (!server || !isMcpServerOn({ id: server.id, onForBots: row.onForBots }, bot)) return [];
      const toolPrefix = server.toolPrefix ?? mcpToolPrefix(server);
      return [{ ...account, status: this.mcpStatus(server), toolPrefix }];
    });
    const server = "serverId" in target ? usable.find((a) => a.serverId === target.serverId) : undefined;
    const toolkit =
      "app" in target
        ? target.app
        : "slug" in target
          ? toolkitOfSlug(
              target.slug,
              usable.map((a) => a.app),
            )
          : server?.app;
    const accounts = usable.filter((a) => a.app === toolkit).map(({ app: _app, serverId: _server, ...a }) => a);
    if (!toolkit || accounts.length === 0) return null;
    return { toolkit, app: appName(toolkit), accounts, ...(server ? { serverAccount: server.id } : {}) };
  }

  /** All accounts that a search of this Bot can use. */
  private sessionAccounts(access: AppAccess): SessionAccounts {
    const found: Record<string, string[]> = {};
    for (const a of this.accountsOfBot(access))
      if (a.status === "connected" && a.composioAccountId) (found[a.app] ??= []).push(a.composioAccountId);
    return found;
  }

  /** An App can leave the catalog, for example DeepWiki (#283). Its server is then a custom MCP server of the User. */
  private releaseOldMcpApps(): void {
    const { mcpServers } = schema;
    const rows = this.db.select().from(mcpServers).where(isNotNull(mcpServers.catalogId)).all();
    for (const { id, catalogId } of rows)
      if (!mcpApp(catalogId!)) this.db.update(mcpServers).set({ catalogId: null }).where(eq(mcpServers.id, id)).run();
  }

  /** Each MCP server of the catalog has one App Account. This also repairs a change from an older version. */
  private matchMcpAccounts(): void {
    const { appAccounts, mcpServers } = schema;
    const accounts = this.db.select().from(appAccounts).where(eq(appAccounts.path, "mcp")).all();
    const servers = this.db.select().from(mcpServers).where(isNotNull(mcpServers.catalogId)).all();
    for (const account of accounts)
      if (!servers.some((s) => s.id === account.mcpServerId))
        this.db.delete(appAccounts).where(eq(appAccounts.id, account.id)).run();
    for (const { id, catalogId, createdAt } of servers) {
      if (accounts.some((a) => a.mcpServerId === id)) continue;
      this.db
        .insert(appAccounts)
        .values({
          id: `acc_${crypto.randomUUID()}`,
          app: catalogId!,
          path: "mcp",
          mcpServerId: id,
          connectedAt: createdAt,
          createdAt,
          updatedAt: createdAt,
        })
        .run();
    }
  }

  /** Saves a new server. For an App it is a new account: only the first one of the App is on for the Bots (#238). */
  private insertMcpServer(values: typeof schema.mcpServers.$inferInsert, who?: VendorAccount): void {
    const others = values.catalogId ? this.accountsOf(values.catalogId) : [];
    // Two accounts without a name and an address look the same, so the User could not select one.
    const isSame = !who?.identity && others.some((a) => a.path === "mcp" && !a.name && !a.identity);
    const names = new Set(others.map((a) => a.name?.toLowerCase()));
    let n = 2;
    while (names.has(`${values.name} ${n}`.toLowerCase())) n += 1;
    this.db.insert(schema.mcpServers).values(values).run();
    this.matchMcpAccounts();
    const { appAccounts } = schema;
    const account = {
      onForBots: others.length === 0,
      name: isSame ? `${values.name} ${n}` : null,
      identity: who?.identity ?? null,
      vendorSubject: who?.subject ?? null,
    };
    this.db.update(appAccounts).set(account).where(eq(appAccounts.mcpServerId, values.id)).run();
  }

  /** Most vendors give no identity. Then only this time says that the account can be a different one (#233). */
  private signedInAgain(mcpServerId: string, now: number, who?: VendorAccount): void {
    const { appAccounts } = schema;
    const account = { identity: who?.identity ?? null, vendorSubject: who?.subject ?? null };
    this.db
      .update(appAccounts)
      .set({ connectedAt: now, updatedAt: now, ...account })
      .where(eq(appAccounts.mcpServerId, mcpServerId))
      .run();
  }

  private accountOfServer(mcpServerId: string): AppAccountRow | undefined {
    const { appAccounts } = schema;
    return this.db.select().from(appAccounts).where(eq(appAccounts.mcpServerId, mcpServerId)).get();
  }

  /**
   * The name of a server in a message. An App with more accounts also says which one it is, but only with the name from
   * the User: the Model reads this text, and the address comes from the vendor.
   */
  private mcpLabel({ id, name, catalogId }: Pick<McpServerRow, "id" | "name" | "catalogId">): string {
    const account = catalogId ? this.accountOfServer(id) : undefined;
    return account?.name && this.accountsOf(account.app).length > 1 ? `${name} (${account.name})` : name;
  }

  /**
   * Accounts from before #238 have no `vendorSubject`. When the saved tokens still have the ID token, it says who
   * signed in. No tokens go to the vendor.
   */
  private async findOldVendorAccounts(app: string): Promise<void> {
    const { appAccounts } = schema;
    for (const { id, mcpServerId, vendorSubject } of this.accountsOf(app)) {
      const row = mcpServerId && vendorSubject === null ? this.findMcpRow(mcpServerId) : undefined;
      if (!row?.oauth) continue;
      const saved = await this.unseal<McpOAuthConnection>(row.oauth, row.id, MCP_OAUTH).catch(() => null);
      const who = saved && (await vendorAccount(saved, this.userId));
      // A new sign-in can finish during the decryption.
      if (!who?.subject || oauthVersion(this.findMcpRow(row.id)) !== oauthVersion(row)) continue;
      const values = { vendorSubject: who.subject, identity: who.identity };
      this.db.update(appAccounts).set(values).where(eq(appAccounts.id, id)).run();
    }
  }

  private toApp(app: string, rows: AppAccountRow[]): AppConnection {
    const accounts = rows.map((row) => ({
      id: row.id,
      name: row.name,
      identity: row.identity,
      status: row.status ?? ("error" as const),
      onForBots: row.onForBots,
      connectedAt: row.connectedAt === null ? null : new Date(row.connectedAt).toISOString(),
      updatedAt: new Date(row.updatedAt).toISOString(),
    }));
    const first = this.firstAccount(rows)!;
    const { status, name, identity, connectedAt, updatedAt } = accounts.find((a) => a.id === first.id)!;
    return {
      toolkit: app,
      name: appName(app),
      status,
      accountLabel: name ?? identity,
      connectedAt,
      updatedAt,
      accounts,
    };
  }

  /** One item for each App with all its accounts. */
  async listApps(): Promise<AppConnection[]> {
    const apps = new Map<string, AppAccountRow[]>();
    for (const row of this.composioAccounts()) apps.set(row.app, [...(apps.get(row.app) ?? []), row]);
    return [...apps].map(([app, rows]) => this.toApp(app, rows));
  }

  private syncAppForSecret(name: string) {
    const { mcpServers } = schema;
    if (this.db.select({ id: mcpServers.id }).from(mcpServers).where(eq(mcpServers.authSecretName, name)).get())
      this.syncConnectedApps();
  }

  private appSync = Promise.resolve();
  private lastApps?: string;

  /** Publish only known App IDs. Serialize snapshots so a disconnect wins over a pending write. */
  private syncConnectedApps() {
    this.appSync = this.appSync
      .then(async () => {
        const connected = new Set(
          this.composioAccounts()
            .filter((row) => row.status === "connected")
            .map((row) => row.app),
        );
        for (const row of this.db
          .select()
          .from(schema.mcpServers)
          .where(isNotNull(schema.mcpServers.catalogId))
          .all()) {
          if (this.mcpStatus(row) === "connected") connected.add(row.catalogId!);
        }
        const ids = JSON.stringify(APP_CATALOG.filter((app) => connected.has(app.toolkit)).map((app) => app.toolkit));
        if (ids === this.lastApps) return;
        await this.env.DB.batch([
          this.env.DB.prepare("DELETE FROM admin_apps WHERE user_id=?").bind(this.userId),
          this.env.DB.prepare(
            "INSERT OR IGNORE INTO admin_apps(user_id,toolkit) SELECT u.id,j.value FROM user u,json_each(?) j WHERE u.id=?",
          ).bind(ids, this.userId),
        ]);
        this.lastApps = ids;
      })
      .catch(() => {
        this.lastApps = undefined;
      });
    this.ctx.waitUntil(this.appSync);
  }

  async appCatalog(): Promise<AppCatalogItem[]> {
    this.syncConnectedApps();
    const apps = await this.listApps();
    const connected = new Set(apps.filter((a) => a.status === "connected").map((a) => a.toolkit));
    const servers = new Set(
      this.db
        .select()
        .from(schema.mcpServers)
        .where(isNotNull(schema.mcpServers.catalogId))
        .all()
        .flatMap((row) => (this.mcpStatus(row) === "connected" ? [row.catalogId!] : [])),
    );
    const listed = new Set(APP_CATALOG.map((c) => c.toolkit));
    const others = apps
      .filter((a) => !listed.has(a.toolkit))
      .map((a) => ({ toolkit: a.toolkit, name: a.name, category: null, description: "" }));
    return [...APP_CATALOG, ...others].map((c) => ({
      ...c,
      connected: connected.has(c.toolkit) || servers.has(c.toolkit),
      usageRank: appUsageRank(c.toolkit),
      connection: appConnectionType(c.toolkit),
    }));
  }

  /** What one App can do, from the catalog files. It needs no Composio Key. `null`: Duck Bot does not know the App. */
  async appDetails(toolkit: string): Promise<AppDetails | null> {
    const app = (await this.appCatalog()).find((a) => a.toolkit === toolkit);
    if (!app) return null;
    const { name, description, category } = app;
    const mcp = mcpApp(toolkit)?.mcp;
    return {
      toolkit,
      name,
      description,
      category,
      // The Composio tools are not the tools of the MCP server.
      tools: mcp ? null : appToolGroups(toolkit),
      toolsCheckedOn: APP_TOOLS_CHECKED_ON,
      mcp: mcp
        ? {
            developer: mcp.developer,
            website: mcp.website,
            scope: [...mcp.scope],
            key: mcp.key ? { page: mcp.key.page, host: new URL(this.mcpAppUrl(toolkit, mcp.url)).host } : null,
            inComposio: inComposio(toolkit),
          }
        : null,
    };
  }

  /** Composio sign-in link (expires in 10 minutes). The App shows as `needs-sign-in` until it connects. */
  async connectApp(toolkit: string, raw?: unknown): Promise<AppConnectLink> {
    return rpc(() => this.connectAppImpl(toolkit, ConnectAppInput.optional().parse(raw)));
  }

  /** The record that a new sign-in is for. `undefined`: it needs a new one. An App has one unfinished record at most. */
  private signInTarget(toolkit: string, input: ConnectAppInput | undefined): AppAccountRow | undefined {
    const rows = this.composioAccounts(toolkit);
    let row = this.firstAccount(rows);
    if (input && "account" in input) {
      row = rows.find((a) => a.id === input.account);
      if (!row) throw codedError("not_found", "This account is not there any more.");
    } else if (input) row = rows.find((a) => !isAppAccount(a));
    if (row?.status === "connected") throw new HubConflictError(`${appName(toolkit)} is already connected.`);
    // A new sign-in to an account that is there needs no place.
    if (!row || !isAppAccount(row)) this.requireRoom(toolkit);
    return row;
  }

  private async connectAppImpl(toolkit: string, input: ConnectAppInput | undefined): Promise<AppConnectLink> {
    const { appAccounts } = schema;
    this.signInTarget(toolkit, input);
    const link = await this.withSession({}, null, (c, s) => c.link(s, toolkit));
    // Another request can finish while Composio answers.
    const existing = this.signInTarget(toolkit, input);
    const nowMs = Date.now();
    if (existing) {
      // The User can finish an older page, so its account stays known.
      const signIns = [...existing.signIns, link.connectedAccountId];
      this.db.update(appAccounts).set({ signIns, updatedAt: nowMs }).where(eq(appAccounts.id, existing.id)).run();
    } else {
      this.db
        .insert(appAccounts)
        .values({
          id: `acc_${crypto.randomUUID()}`,
          app: toolkit,
          path: "composio",
          status: "needs-sign-in",
          signIns: [link.connectedAccountId],
          // `refreshApps` decides it at the end of the sign-in.
          onForBots: false,
          createdAt: nowMs,
          updatedAt: nowMs,
        })
        .run();
    }
    logEvent("info", "apps.link_created", { userId: this.userId, toolkit });
    return { toolkit, redirectUrl: link.redirectUrl, expiresAt: new Date(nowMs + APP_LINK_TTL_MS).toISOString() };
  }

  /**
   * Sync the App Accounts from Composio. Returns toolkits that became connected now. An App whose
   * sign-in expired needs a new sign-in, but only a complete answer can say that. An error changes nothing.
   *
   * An account at Composio counts only when a sign-in of Duck Bot made it. Another account of the same App
   * never replaces it: the User did not choose it here.
   *
   * The first account of an App is on for the Bots. Each other one is off for every Bot. A new sign-in with a
   * different address is another account, so it never takes the place, and the Bots, of the old one.
   *
   * `notAdded`: Apps with a sign-in that finished after the App had five accounts. No call uses that sign-in.
   */
  async refreshApps(): Promise<{ apps: AppConnection[]; newlyConnected: string[]; notAdded: string[] }> {
    return rpc(() => this.refreshAppsImpl());
  }

  private async refreshAppsImpl(): Promise<{ apps: AppConnection[]; newlyConnected: string[]; notAdded: string[] }> {
    const { appAccounts } = schema;
    const askedAt = Date.now();
    const { accounts, complete } = await (await this.composio()).connectedAccounts(this.userId);
    const nowMs = Date.now();
    const newlyConnected: string[] = [];
    const notAdded = new Set<string>();
    for (const row of this.composioAccounts()) {
      const active = (id: string | null) =>
        accounts.find((a) => a.id === id && a.toolkit === row.app && a.active) ?? null;
      const save = (values: Partial<typeof appAccounts.$inferInsert>) =>
        this.db.update(appAccounts).set(values).where(eq(appAccounts.id, row.id)).run();
      if (row.status === "connected") {
        const account = active(row.composioAccountId);
        if (account) {
          if (account.identity && account.identity !== row.identity) save({ identity: account.identity });
        } else if (complete && row.updatedAt < askedAt) {
          // An App that connected after the question is not in the answer.
          // `connectedAt` stays: it worked before. `updatedAt` stays too, because it is the start of a sign-in.
          save({ status: "needs-sign-in" });
          logEvent("info", "apps.sign_in_expired", { userId: this.userId, toolkit: row.app });
        }
        continue;
      }
      const found = [...row.signIns]
        .reverse()
        .concat(row.composioAccountId ?? [])
        .flatMap((id) => active(id) ?? []);
      const account = found.find((a) => !this.isOtherIdentity(row, a));
      if (!account) {
        if (!found[0]) continue;
        const { id } = found[0];
        if (this.hasRoom(row.app)) {
          save({ signIns: row.signIns.filter((s) => s !== id) });
          this.addAccount(row.app, found[0], nowMs);
        } else {
          save(setAside(row, id));
          notAdded.add(row.app);
        }
        continue;
      }
      let { onForBots } = row;
      if (!isAppAccount(row)) {
        if (!this.hasRoom(row.app)) {
          save(setAside(row, account.id));
          notAdded.add(row.app);
          continue;
        }
        onForBots = this.accountsOf(row.app).length === 0;
      }
      save({
        status: "connected",
        onForBots,
        composioAccountId: account.id,
        identity: account.identity,
        signIns: [],
        // Another finished sign-in must not become the account later without the User.
        unused: [...row.unused, ...row.signIns, ...(row.composioAccountId ? [row.composioAccountId] : [])].filter(
          (id) => id !== account.id,
        ),
        connectedAt: nowMs,
        updatedAt: nowMs,
      });
      // An account that is off changes nothing for a Bot.
      if (onForBots) newlyConnected.push(row.app);
    }
    this.syncConnectedApps();
    return { apps: await this.listApps(), newlyConnected, notAdded: [...notAdded] };
  }

  /** The User selected another account on the page of the vendor. Without both addresses, nobody knows. */
  private isOtherIdentity(row: AppAccountRow, account: ComposioAccount): boolean {
    if (!isAppAccount(row) || account.id === row.composioAccountId || !row.identity || !account.identity) return false;
    return row.identity.toLowerCase() !== account.identity.toLowerCase();
  }

  /** A new account, off for every Bot. */
  private addAccount(app: string, { id, identity }: ComposioAccount, nowMs: number): void {
    this.db
      .insert(schema.appAccounts)
      .values({
        id: `acc_${crypto.randomUUID()}`,
        app,
        path: "composio",
        identity,
        status: "connected",
        composioAccountId: id,
        onForBots: false,
        connectedAt: nowMs,
        createdAt: nowMs,
        updatedAt: nowMs,
      })
      .run();
  }

  /** The name is only for the User and never goes to Composio. */
  async renameAppAccount(toolkit: string, id: string, raw: unknown): Promise<AppConnection[]> {
    return rpc(() => {
      const { name } = RenameAppAccountInput.parse(raw);
      const accounts = this.accountsOf(toolkit);
      if (!accounts.some((a) => a.id === id)) throw codedError("not_found", "This account is not there any more.");
      const taken = accounts.some((a) => a.id !== id && name !== null && a.name?.toLowerCase() === name.toLowerCase());
      if (taken) throw new HubConflictError(`Another ${appName(toolkit)} account has this name.`);
      const { appAccounts } = schema;
      this.db.update(appAccounts).set({ name }).where(eq(appAccounts.id, id)).run();
      return this.listApps();
    });
  }

  async disconnectApp(toolkit: string): Promise<AppConnection[]> {
    return rpc(() => this.disconnectAppImpl(toolkit));
  }

  /**
   * All accounts of the App. A record, with the vendor identity, goes only after Composio deleted its accounts. A
   * sign-in can start while Composio deletes an account, so each step reads the records again.
   */
  private async disconnectAppImpl(toolkit: string): Promise<AppConnection[]> {
    for (let row; (row = this.composioAccounts(toolkit)[0]);) await this.removeAccount(row.id);
    return this.listApps();
  }

  /**
   * The first step of `Disconnect` for one account: Composio deletes it, or the tokens of its MCP server go, and no call
   * can use it. The record stays until its Routines and Triggers pause, so a stop in the middle is safe to repeat.
   */
  async endAppAccount(toolkit: string, id: string): Promise<void> {
    return rpc(async () => {
      const server = this.accountsOf(toolkit).find((a) => a.id === id)?.mcpServerId;
      if (server) await this.endMcpSignIn(server, false);
      if (this.composioAccounts(toolkit).some((a) => a.id === id)) await this.deleteAtComposio(id);
    });
  }

  /**
   * The last step. Each other account keeps its switches: a Bot that used only this one, without a choice of the User,
   * has no account of the App after it. No other account takes its place.
   */
  async removeAppAccount(toolkit: string, id: string): Promise<void> {
    return rpc(async () => {
      const server = this.accountsOf(toolkit).find((a) => a.id === id)?.mcpServerId;
      if (server) await this.removeCustomMcpServer(server);
      if (this.composioAccounts(toolkit).some((a) => a.id === id)) await this.removeAccount(id);
    });
  }

  private async removeAccount(id: string): Promise<void> {
    await this.deleteAtComposio(id);
    const index = this.triggerIndex();
    for (const entry of Object.values(index)) {
      if (entry.rows) entry.rows = entry.rows.filter((row) => row.accountId !== id);
    }
    this.putSetting("triggerIndex", index);
    this.db.delete(schema.appAccounts).where(eq(schema.appAccounts.id, id)).run();
    this.syncConnectedApps();
  }

  /** Each step is saved, so the next try continues here. No `await` comes after the last check. */
  private async deleteAtComposio(id: string): Promise<void> {
    const { appAccounts } = schema;
    const read = () => this.db.select().from(appAccounts).where(eq(appAccounts.id, id)).get();
    for (let row; (row = read());) {
      const account = row.composioAccountId ?? row.signIns[0] ?? row.unused[0];
      if (!account) return;
      await (await this.composio()).deleteConnectedAccount(account).catch((error: unknown) => {
        if ((error as { status?: number }).status !== 404) throw error;
      });
      const now = read();
      if (!now) return;
      const others = (ids: string[]) => ids.filter((x) => x !== account);
      this.db
        .update(appAccounts)
        .set({
          signIns: others(now.signIns),
          unused: others(now.unused),
          ...(now.composioAccountId === account ? { composioAccountId: null, status: "needs-sign-in" as const } : {}),
        })
        .where(eq(appAccounts.id, id))
        .run();
      if (now.composioAccountId === account) this.syncConnectedApps();
    }
  }

  /**
   * The account of each Trigger from before #235, by the ID of the Trigger. Null: nobody knows it, and Duck Bot does not
   * guess. The migrated connection had no other account beside it until #230. Without it, only an account that was
   * alone when the User approved the Trigger is certain.
   */
  async accountsOfOldTriggers(
    triggers: ReadonlyArray<{ id: string; app: string; createdAt: number }>,
  ): Promise<Record<string, string | null>> {
    const { apps } = schema;
    const accountOf = (app: string, createdAt: number) => {
      const rows = this.composioAccounts(app).filter(isAppAccount);
      const old = this.db.select().from(apps).where(eq(apps.toolkit, app)).get()?.connectedAccountId;
      const migrated = old ? rows.find((a) => a.composioAccountId === old || a.unused.includes(old)) : undefined;
      const before = rows.filter((a) => a !== migrated && a.createdAt <= createdAt);
      if (migrated) return before.length === 0 ? migrated.id : null;
      return before.length === 1 ? before[0]!.id : null;
    };
    return Object.fromEntries(triggers.map((t) => [t.id, accountOf(t.app, t.createdAt)]));
  }

  /** `find_app_tools` backend. Classes come from server rules (`classifyAppTool`). */
  async findAppTools(query: string, config: AppAccess): Promise<AppToolMatch[]> {
    return rpc(() => this.findAppToolsImpl(query, config));
  }

  private async findAppToolsImpl(query: string, config: AppAccess): Promise<AppToolMatch[]> {
    const search = (accounts: SessionAccounts) => {
      const toolkits = Object.keys(accounts);
      if (toolkits.length === 0) return Promise.resolve([]);
      return this.withSession({ ...config, toolkits }, accounts, (c, s) => c.searchTools(s, query, toolkits));
    };
    const accounts = this.sessionAccounts(config);
    try {
      return await search(accounts);
    } catch (error) {
      // One account that ended at Composio must not stop the search in the other Apps.
      await this.refreshAppsImpl().catch(() => undefined);
      const now = this.sessionAccounts(config);
      if (JSON.stringify(now) === JSON.stringify(accounts)) throw error;
      return search(now);
    }
  }

  /**
   * `use_app_tool` backend. The Composio key never leaves this DO. `accountId`: the App Account of this call. A Bot
   * with one account needs none. With more, a call without it goes nowhere: Duck Bot never guesses an account.
   */
  async executeAppTool(
    slug: string,
    args: Record<string, unknown>,
    config: AppAccess,
    accountId?: string,
  ): Promise<unknown> {
    return rpc(() => this.executeAppToolImpl(slug, args, config, accountId));
  }

  private async executeAppToolImpl(
    slug: string,
    args: Record<string, unknown>,
    config: AppAccess,
    accountId: string | undefined,
  ): Promise<unknown> {
    if (!isAppToolAllowed(slug, config.toolkits)) {
      throw codedError("forbidden", "This App is not connected for this Bot");
    }
    const accounts = this.accountsOfBot(config);
    const app = toolkitOfSlug(
      slug,
      accounts.map((a) => a.app),
    );
    const mine = accounts.filter((a) => a.app === app);
    // An account that needs a sign-in counts too. Else its call would go to the other account.
    if (mine.length > 1 && accountId === undefined)
      throw codedError(
        "conflict",
        `This Bot can use ${mine.length} ${appName(app!)} accounts, and this call names none. Nothing ran. Ask the User which account to use. Never choose one yourself.`,
      );
    const row = accountId === undefined ? mine[0] : mine.find((a) => a.id === accountId);
    const account = row?.status === "connected" ? row.composioAccountId : null;
    if (!app || !account) throw codedError("forbidden", "This App is not connected for this Bot");
    const apiKey = await this.internalSecret(COMPOSIO_KEY_NAME);
    const result = await this.withSession({ ...config, toolkits: [app] }, { [app]: [account] }, (c, s) =>
      c.executeTool(s, slug, args, account),
    );
    return apiKey ? JSON.parse(redactSecrets(JSON.stringify(result ?? null), [apiKey])) : result;
  }

  /**
   * An App tool failed. Ask Composio one time if the sign-in still works, because only Composio knows it.
   * `accountId`: the account of the call.
   */
  async appSignInExpired(toolkit: string, access: AppAccess = {}, accountId?: string): Promise<boolean> {
    const read = () =>
      this.accountsOfBot(access).filter((a) => a.app === toolkit && (accountId === undefined || a.id === accountId));
    // With more accounts, nobody knows which one the call was for.
    if (read().length !== 1) return false;
    if (read()[0]!.status === "connected") await this.refreshAppsImpl().catch(() => undefined);
    return read()[0]?.status === "needs-sign-in";
  }

  /**
   * Trigger webhook endpoint id (opaque). The Worker maps it to this User in KV; the signing
   * secret stays in Vault (`COMPOSIO_WEBHOOK_SECRET`).
   */
  async ensureWebhookHook(): Promise<{ hookId: string }> {
    let hookId = this.getSetting<string>("composio:hookId");
    if (!hookId) {
      hookId = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "");
      this.putSetting("composio:hookId", hookId);
    }
    await this.env.KV.put(`composio-hook:${hookId}`, this.userId);
    return { hookId };
  }

  private triggerIndex(): TriggerIndex {
    return this.getSetting<TriggerIndex>("triggerIndex") ?? {};
  }

  /** A missing entry belongs to an older Bot. A null list means that a write can still be in progress. */
  async triggerTargets(botIds: string[], app: string, event: string, account: string) {
    const index = this.triggerIndex();
    const targets: Array<{ botId: string; rebuild?: string }> = [];
    for (const botId of botIds) {
      const entry = index[botId];
      if (!entry?.rows) targets.push({ botId, rebuild: entry?.version ?? "" });
      else if (
        entry.rows.some(
          (r) =>
            r.status === "active" &&
            r.app === app.toLowerCase() &&
            r.accountId === account &&
            (r.event === event || r.event === "*"),
        )
      )
        targets.push({ botId });
    }
    return targets;
  }

  async invalidateTriggerRoutes(botId: string): Promise<string> {
    this.refuseDeletedBot(botId);
    if (this.removedObjects().some((item) => item.kind === "bot" && item.id === botId)) {
      throw codedError("not_found", "Bot not found");
    }
    const version = crypto.randomUUID();
    this.putSetting("triggerIndex", { ...this.triggerIndex(), [botId]: { version, rows: null } });
    return version;
  }

  /** Ignore a snapshot from before another change, deletion or Disconnect. */
  async saveTriggerRoutes(botId: string, version: string, rows: TriggerRoute[]): Promise<void> {
    const index = this.triggerIndex();
    if (
      (index[botId]?.version ?? "") !== version ||
      this.deletions.has(botId) ||
      this.removedObjects().some((item) => item.kind === "bot" && item.id === botId)
    )
      return;
    const accounts = new Set(this.composioAccounts().map((a) => a.id));
    index[botId] = { version, rows: rows.filter((r) => r.accountId && accounts.has(r.accountId)) };
    this.putSetting("triggerIndex", index);
  }

  /** Verify a Composio Trigger webhook with the User's signing secret and parse the event. */
  async verifyTriggerWebhook(headers: Record<string, string>, rawBody: string): Promise<TriggerEventInput> {
    return rpc(() => this.verifyTriggerWebhookImpl(headers, rawBody));
  }

  private async verifyTriggerWebhookImpl(headers: Record<string, string>, rawBody: string): Promise<TriggerEventInput> {
    const fields = new Headers(headers);
    if (!fields.get("webhook-signature")) throw codedError("unauthorized", "Missing webhook signature");
    const secret = await this.internalSecret(COMPOSIO_WEBHOOK_SECRET_NAME);
    if (!secret) throw new HubConflictError("No webhook secret");
    await verifyComposioWebhook(secret, fields, rawBody);
    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      throw codedError("bad_request", "Invalid JSON");
    }
    const event = ComposioTriggerEvent.parse(payload);
    const owner = event.metadata.user_id;
    if (owner && owner !== this.userId) throw new HubConflictError("Webhook user does not match");
    // Only the account that calls use now. An earlier one, or one that Duck Bot does not know, wakes no Bot.
    const connected = event.metadata.connected_account_id;
    const account = this.composioAccounts().find(
      (a) => connected !== undefined && a.composioAccountId === connected && isAppAccount(a),
    );
    return {
      eventId: event.id,
      source: "composio",
      account: account?.id ?? null,
      app:
        account?.app ??
        event.metadata.toolkit_slug ??
        event.metadata.trigger_slug.split("_")[0]?.toLowerCase() ??
        "app",
      event: event.metadata.trigger_slug,
      receivedAt: new Date().toISOString(),
      data: event.data,
    };
  }

  // ---------------------------------------------------- custom HTTPS MCP

  /** Running calls, so that a stopped Run can end its call. */
  private readonly mcpCalls = new Map<string, AbortController>();

  /** For the address checks of a sign-in. Tests replace it. */
  protected mcpOAuthOptions(): McpOAuthOptions {
    return { allowInsecureLocalhost: this.allowInsecureLocalhost };
  }

  /** Servers from before the migration `0007_*` have no tool prefix yet. */
  private nameOldMcpServers(): void {
    const { id, name, toolPrefix } = schema.mcpServers;
    const old = this.db.select({ id, name }).from(schema.mcpServers).where(isNull(toolPrefix)).all();
    for (const [server, prefix] of prefixesOfOldServers(old))
      this.db.update(schema.mcpServers).set({ toolPrefix: prefix }).where(eq(id, server)).run();
  }

  private async seal(value: unknown, id: string, purpose: string): Promise<SealedSecret> {
    return sealSecret(await resolveMasterKey(this.env), JSON.stringify(value), secretAad(this.userId, id, purpose));
  }

  private async unseal<T>(sealed: unknown, id: string, purpose: string): Promise<T> {
    const master = await resolveMasterKey(this.env);
    return JSON.parse(await openSecret(master, sealed as SealedSecret, secretAad(this.userId, id, purpose))) as T;
  }

  private findMcpRow(id: string): McpServerRow | undefined {
    return this.db.select().from(schema.mcpServers).where(eq(schema.mcpServers.id, id)).get();
  }

  private mcpRow(id: string): McpServerRow {
    const row = this.findMcpRow(id);
    if (!row) throw new HubConflictError("MCP server not found");
    return row;
  }

  private mcpProblem(row: McpServerRow, reason: McpProblem["reason"], detail: string, cause?: unknown) {
    const resetsAt = reason === "limit" ? ((row.limit as McpLimit | null)?.resetsAt ?? null) : null;
    return new McpProblemError(
      {
        code: "mcp",
        server: row.id,
        name: this.mcpLabel(row),
        reason,
        resetsAt: resetsAt === null ? null : new Date(resetsAt).toISOString(),
      },
      detail,
      cause,
    );
  }

  /** Reads of a sign-in, by server. A refresh runs in the read, so calls at the same time wait for the same one. */
  private readonly mcpReads = new Map<string, Promise<McpAccess>>();

  /** The token for a call. `refused`: the server did not accept this token, so it needs a new one. */
  private async mcpAccess(row: McpServerRow, refused?: string): Promise<McpAccess> {
    if (!row.oauth) {
      const token = row.authSecretName ? await this.resolveSecretValue(row.authSecretName, row.url) : null;
      return { token, secrets: token === null ? [] : [token], version: null };
    }
    for (;;) {
      const running = this.mcpReads.get(row.id);
      if (running) {
        const access = await running;
        // The other call did not know that the server refused this token.
        if (access.token !== refused) return access;
        continue;
      }
      const read = this.keepAliveWhile(() => this.readMcpSignIn(row.id, refused));
      this.mcpReads.set(row.id, read);
      try {
        return await read;
      } finally {
        this.mcpReads.delete(row.id);
      }
    }
  }

  /**
   * The saved token, or a new one when it ended or the server refused it.
   *
   * SQLite holds each request to the network until the writes before it are on the disk. So the mark
   * is saved before the refresh token goes out, and the new tokens before a call uses them.
   */
  private async readMcpSignIn(id: string, refused?: string): Promise<McpAccess> {
    const row = this.mcpRow(id);
    if (this.mcpStatus(row) === "needs-sign-in") {
      if (row.catalogId) this.syncConnectedApps();
      throw this.mcpProblem(row, "sign-in", "The MCP server needs sign-in");
    }
    const version = oauthVersion(row);
    const now = () => oauthVersion(this.findMcpRow(id));
    const connection = await this.unseal<McpOAuthConnection>(row.oauth, id, MCP_OAUTH);
    const { access_token: token } = connection.tokens;
    const expired = row.oauthExpiresAt !== null && row.oauthExpiresAt <= Date.now();
    if (!expired && token !== refused) return { token, secrets: secretsOf(connection), version };

    const save = (values: Partial<typeof schema.mcpServers.$inferInsert>) =>
      this.db.update(schema.mcpServers).set(values).where(eq(schema.mcpServers.id, id)).run();
    let next: McpOAuthConnection | null = null;
    try {
      const sentAt = Date.now();
      next = await refreshMcpSignIn(
        connection,
        () => {
          // `Disconnect` or a new sign-in came first: this refresh token must not go out.
          if (now() !== version) throw new McpRefreshError(false);
          save({ oauthRefreshSentAt: Date.now() });
        },
        this.mcpOAuthOptions(),
      );
      const oauth = await this.seal(next, id, MCP_OAUTH);
      if (now() === version) {
        save({ oauth, ...this.mcpTokenTimes(next, sentAt), oauthRefreshSentAt: null });
        logEvent("info", "mcp.token_refreshed", { userId: this.userId, serverId: id });
        return { token: next.tokens.access_token, secrets: secretsOf(next), version: oauthVersion(this.mcpRow(id)) };
      }
    } catch (error) {
      if (now() === version) {
        const ended = !(error instanceof McpRefreshError) || error.ended;
        save({ oauthRefreshSentAt: null, ...(ended ? { status: "needs-sign-in" as const } : {}) });
        if (ended && row.catalogId) this.syncConnectedApps();
        logEvent("warn", "mcp.refresh_failed", { userId: this.userId, serverId: id, ended, ...errorFields(error) });
        throw ended
          ? this.mcpProblem(row, "sign-in", "The MCP server needs sign-in")
          : this.mcpProblem(row, "not-connected", (error as McpRefreshError).message);
      }
    }
    // The row changed during the refresh. After `Disconnect` or a new client ID, the new tokens must not stay alive.
    const last = this.findMcpRow(id);
    if (next && (!last?.oauth || last.oauthClientId !== row.oauthClientId)) this.revokeInBackground(id, next);
    return this.readMcpSignIn(id, refused);
  }

  private mcpTokenTimes({ tokens }: McpOAuthConnection, now: number) {
    return {
      oauthExpiresAt: tokens.expires_in === undefined ? null : now + tokens.expires_in * 1000,
      oauthRenews: tokens.refresh_token !== undefined,
    };
  }

  /** Duck Bot stopped between a refresh and its answer. Nobody knows if the server used the refresh token. */
  private endBrokenMcpRefreshes(): void {
    const { oauthRefreshSentAt } = schema.mcpServers;
    const ended = this.db
      .update(schema.mcpServers)
      .set({ status: "needs-sign-in", oauthRefreshSentAt: null })
      .where(isNotNull(oauthRefreshSentAt))
      .returning({ app: schema.mcpServers.catalogId })
      .all();
    if (ended.some((row) => row.app)) this.syncConnectedApps();
  }

  /** The User does not wait for the vendor. */
  private revokeInBackground(id: string, connection: McpOAuthConnection): void {
    this.ctx.waitUntil(
      this.keepAliveWhile(() => revokeMcpSignIn(connection, this.mcpOAuthOptions())).then(
        (result) => logEvent("info", "mcp.sign_in_revoked", { userId: this.userId, serverId: id, result }),
        (error: unknown) =>
          logEvent("warn", "mcp.revoke_failed", { userId: this.userId, serverId: id, ...errorFields(error) }),
      ),
    );
  }

  /** The limit that is still on, or null. */
  private mcpLimit(row: McpServerRow): McpLimit | null {
    const limit = row.limit as McpLimit | null;
    return limit && limit.until > Date.now() ? limit : null;
  }

  private requireMcpSignIn(row: McpServerRow) {
    this.db.update(schema.mcpServers).set({ status: "needs-sign-in" }).where(eq(schema.mcpServers.id, row.id)).run();
    if (row.catalogId) this.syncConnectedApps();
  }

  private saveMcpLimit(id: string, { retryAt }: McpLimitError): McpServerRow {
    const now = Date.now();
    const until = Math.min(retryAt ?? now + UNKNOWN_MCP_LIMIT_MS, now + MAX_MCP_LIMIT_MS);
    const before = this.mcpLimit(this.mcpRow(id));
    // Two calls at the same time can get different answers. The longer pause counts.
    if (before && before.until >= until) return this.mcpRow(id);
    const limit: McpLimit = { until, resetsAt: retryAt };
    this.db.update(schema.mcpServers).set({ limit }).where(eq(schema.mcpServers.id, id)).run();
    logEvent("info", "mcp.limit_reached", { userId: this.userId, serverId: id });
    return this.mcpRow(id);
  }

  /**
   * Runs one operation at a server of the User. After a 401 it gets a new token and runs the operation
   * one more time, only when the server refused the call before it ran. `check` runs again before each try.
   */
  private async withMcpServer<T>(
    id: string,
    run: (client: McpClient) => Promise<T>,
    check: (row: McpServerRow) => void = () => undefined,
  ): Promise<{ result: T; secrets: string[] }> {
    const ready = () => {
      this.refuseStoppedAccount();
      const row = this.mcpRow(id);
      check(row);
      if (mcpAppKey(row.catalogId) && this.mcpStatus(row) === "needs-sign-in")
        throw this.mcpProblem(row, "not-connected", NEEDS_KEY, new McpError(NEEDS_KEY, 401));
      if (this.mcpLimit(row)) throw this.mcpProblem(row, "limit", "The MCP server reached its limit");
      return row;
    };
    let refused: string | undefined;
    for (;;) {
      const access = await this.mcpAccess(ready(), refused);
      // The User can change the server or a tool during the refresh.
      const row = ready();
      const client = this.mcpClientWith(row, access.token);
      try {
        return { result: await run(client), secrets: access.secrets };
      } catch (error) {
        // The User can replace the key during the call. This answer is not for the new one.
        const key = mcpAppKey(row.catalogId);
        const sameKey = async () =>
          !key || (await this.mcpAccess(this.mcpRow(id)).catch(() => null))?.token === access.token;
        if (error instanceof McpLimitError)
          throw this.mcpProblem((await sameKey()) ? this.saveMcpLimit(id, error) : row, "limit", error.message);
        if (!(error instanceof McpError) || error.status === 499) throw error;
        const detail = redactSecrets(error.message, access.secrets);
        if (keyRefused(key, error)) {
          if (await sameKey()) this.requireMcpSignIn(row);
          throw this.mcpProblem(row, "not-connected", NEEDS_KEY, new McpError(NEEDS_KEY, 401));
        }
        if (client.callSent) {
          // The server answered, also with a refusal. All other errors give no result.
          if (error instanceof McpAnswerError || error.status < 500) throw new McpError(detail, error.status);
          throw this.mcpProblem(row, "not-connected", `${detail}. Nobody knows if the tool ran.`);
        }
        if (error.status === 401 && access.version !== null && access.token !== null) {
          if (refused === undefined) {
            refused = access.token;
            continue;
          }
          // The server also refused the new token.
          const current = this.mcpRow(id);
          if (oauthVersion(current) === access.version) this.requireMcpSignIn(row);
          throw this.mcpProblem(current, "sign-in", detail);
        }
        throw this.mcpProblem(row, "not-connected", detail, error);
      }
    }
  }

  /** Each request to an MCP server starts here, so no request to an App that needs a key can go out without one. */
  private mcpClientWith(
    { name, url, catalogId }: Pick<McpServerRow, "name" | "url" | "catalogId">,
    token: string | null,
  ): McpClient {
    const key = mcpAppKey(catalogId);
    if (key && token === null) throw new HubConflictError(`${name} needs a key`);
    const { header, scheme } = key ?? { header: "authorization", scheme: "Bearer " };
    const auth = token === null ? {} : { headers: { [header]: scheme + token } };
    return new McpClient({
      url,
      ...auth,
      noRedirects: key !== undefined,
      limitText: key?.limit,
      allowInsecureLocalhost: this.allowInsecureLocalhost,
    });
  }

  /** The Secret that the User selected for this server is in Vault, for the host of the server. */
  private hasMcpKey({ authSecretName, url }: Pick<McpServerRow, "authSecretName" | "url">): boolean {
    const found = authSecretName === null ? undefined : this.findSecret(authSecretName).found;
    return found !== undefined && bindingAllows(found.binding as SecretBinding, url, gatewayHosts(this.env));
  }

  /**
   * Without a refresh token, the sign-in ends with its access token. Duck Bot then must not show `connected`.
   * The same for an App without its key: from #229, or after the User deleted the Secret.
   */
  private mcpStatus(row: McpServerRow): McpServerRow["status"] {
    if (mcpAppKey(row.catalogId) && !this.hasMcpKey(row)) return "needs-sign-in";
    const ended = row.oauth !== null && row.oauthExpiresAt !== null && row.oauthExpiresAt <= Date.now();
    return ended && row.oauthRenews === false ? "needs-sign-in" : row.status;
  }

  /** Does the User sign in to this server on the page of the vendor? `Disconnect` can stop after it deleted the tokens. */
  private hasSignIn({ oauth, catalogId, status }: McpServerRow): boolean {
    return oauth !== null || (catalogId !== null && !mcpAppKey(catalogId) && status === "needs-sign-in");
  }

  private toMcp(row: McpServerRow): McpServerInfo {
    const account = row.catalogId ? this.accountOfServer(row.id) : undefined;
    const tools = (row.tools as StoredMcpTool[]).map((tool) => {
      const { inputSchema: _schema, annotations: _hints, ...t } = tool;
      return { ...t, version: toolVersion(tool) };
    });
    const limit = this.mcpLimit(row);
    return {
      id: row.id,
      name: row.name,
      url: row.url,
      app: row.catalogId,
      status: this.mcpStatus(row),
      authSecretName: row.authSecretName,
      signedIn: this.hasSignIn(row),
      clientId: row.oauthClientId,
      limit: limit && { resetsAt: limit.resetsAt === null ? null : new Date(limit.resetsAt).toISOString() },
      tools,
      account: account && {
        id: account.id,
        name: account.name,
        identity: account.identity,
        onForBots: account.onForBots,
        connectedAt: account.connectedAt === null ? null : new Date(account.connectedAt).toISOString(),
      },
      createdAt: new Date(row.createdAt).toISOString(),
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  }

  async listCustomMcpServers(): Promise<McpServerInfo[]> {
    this.syncConnectedApps();
    return this.db
      .select()
      .from(schema.mcpServers)
      .all()
      .map((r) => this.toMcp(r));
  }

  /**
   * `secrets`: a server can put the token that it got in the text of a tool.
   *
   * A tool keeps its confirmed class only when its definition is the same. A changed description can
   * carry instructions for the Model, so each change needs a new confirmation.
   */
  private reviewTools(found: McpTool[], secrets: string[], previous: StoredMcpTool[] = []): StoredMcpTool[] {
    const tools = JSON.parse(redactSecrets(JSON.stringify(found), secrets)) as McpTool[];
    return tools.map((t) => {
      const tool = {
        name: t.name,
        description: t.description,
        suggestedActionClass: suggestMcpActionClass(t.annotations),
        inputSchema: t.inputSchema,
        annotations: t.annotations,
        // A tool is unusable until the User confirms its class.
        actionClass: null,
      };
      const before = previous.find((p) => p.name === t.name);
      if (!before) return tool;
      // An old tool has only its suggested class to compare.
      const hints = before.annotations ? [before.annotations, t.annotations] : [null, null];
      const same = toolDefinition(before, hints[0]) === toolDefinition(tool, hints[1]);
      return same ? { ...tool, actionClass: before.actionClass } : tool;
    });
  }

  /**
   * Add a server and discover its tools. Every tool waits for the User to confirm its class. With
   * `start`, a server that needs OAuth gives a sign-in page, and Duck Bot saves no server.
   */
  async addCustomMcpServer(raw: unknown): Promise<McpServerInfo>;
  async addCustomMcpServer(
    raw: unknown,
    start: McpSignInStart | null,
  ): Promise<McpServerInfo | McpSignIn | McpClientRequest>;
  async addCustomMcpServer(
    raw: unknown,
    start: McpSignInStart | null = null,
  ): Promise<McpServerInfo | McpSignIn | McpClientRequest> {
    return rpc(() => this.addCustomMcpServerImpl(raw, start));
  }

  private async addCustomMcpServerImpl(
    raw: unknown,
    start: McpSignInStart | null,
  ): Promise<McpServerInfo | McpSignIn | McpClientRequest> {
    const { app: catalogId = null, key, add, server, ...input } = this.mcpServerInput(raw);
    if (catalogId && mcpAppKey(catalogId))
      // The check for a key that another account has needs the final keys of the App.
      return this.oneAtATime(`mcp-key:${catalogId}`, () =>
        this.connectAppWithKey(catalogId, input, key, { add, server }),
      );
    if (key) throw codedError("bad_request", "This App does not connect with a key");
    const requireNew = () => {
      const problem = catalogId && this.mcpAppProblem(catalogId, input.name, add);
      if (problem) throw new HubConflictError(problem);
    };
    requireNew();
    const id = `mcp_${crypto.randomUUID()}`;
    const row = {
      id,
      name: input.name,
      toolPrefix: mcpToolPrefix({ id, name: input.name }),
      url: input.url,
      catalogId,
      authSecretName: input.authSecretName ?? null,
      status: "connected" as const,
      oauth: null,
      oauthClientId: null,
      oauthExpiresAt: null,
      oauthRenews: null,
      oauthRefreshSentAt: null,
      limit: null,
      tools: [] as unknown[],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const { token, secrets } = await this.mcpAccess({ ...row, status: "connected" });
    const client = this.mcpClientWith(row, token);
    let status: "connected" | "needs-sign-in" | "error" = "connected";
    try {
      row.tools = this.reviewTools(await client.listTools(), secrets);
    } catch (error) {
      if (start && input.signIn && !row.authSecretName && (error as { status?: number }).status === 401) {
        const signIn = await this.startMcpSignIn(row, input.signIn, client.challenge, start, input.client, add);
        if (signIn) return signIn;
      }
      if (catalogId) {
        // Without a sign-in there is nothing to repair later, so Duck Bot saves nothing.
        logEvent("warn", "mcp.app_not_connected", { userId: this.userId, app: catalogId, ...errorFields(error) });
        const what =
          error instanceof McpLimitError ? "reached its limit. Try again later." : "did not connect. Try again.";
        throw new HubConflictError(`${input.name} ${what}`);
      }
      status = (error as { status?: number }).status === 401 ? "needs-sign-in" : "error";
      logEvent("warn", "mcp.discover_failed", { userId: this.userId, ...errorFields(error) });
    }
    requireNew();
    if (add) throw new HubConflictError(`${input.name} needs no sign-in, so it has only one account.`);
    this.insertMcpServer({ ...row, status });
    this.syncConnectedApps();
    return this.toMcp({ ...row, status });
  }

  /** The User sends an address, or an App of the catalog. The address of an App comes only from the catalog. */
  private mcpServerInput(raw: unknown): AddMcpServerInput & Partial<Omit<ConnectMcpAppInput, "signIn" | "client">> {
    const chosen = ConnectMcpAppInput.safeParse(raw);
    if (!chosen.success) return AddMcpServerInput.parse(raw);
    const { app, ...others } = chosen.data;
    const entry = mcpApp(app);
    if (!entry) throw codedError("bad_request", "This App does not connect through an MCP server");
    return { app, name: entry.name, url: this.mcpAppUrl(app, entry.mcp.url), ...others };
  }

  private mcpAppUrl(app: string, url: string): string {
    const base = this.env.APP_MCP_BASE_URL;
    return base ? `${base}/${app}/mcp` : url;
  }

  /**
   * Connects an App with a key of the User, or replaces its key. The key must work first: a refused key saves
   * nothing, and an old connection stays as it was. The server keeps its id, so its tools and its Bots stay.
   * `add`: another account. `server`: the account that gets the new key, which an App with more accounts needs.
   */
  private async connectAppWithKey(
    app: string,
    { name, url }: Pick<AddMcpServerInput, "name" | "url">,
    given: McpAppKeyInput | undefined,
    { add, server: wanted }: Pick<ConnectMcpAppInput, "add" | "server">,
  ): Promise<McpServerInfo> {
    const { mcpServers } = schema;
    const key = mcpAppKey(app)!;
    if (!given) throw new HubConflictError(`${name} needs a key. Add it on the page of the App.`);
    const servers = () => this.db.select().from(mcpServers).where(eq(mcpServers.catalogId, app)).all();
    const find = () => (add ? undefined : servers().find((s) => wanted === undefined || s.id === wanted));
    const before = find();
    if (wanted !== undefined && !before) throw codedError("not_found", "This account is not there any more.");
    if (!add && wanted === undefined && servers().length > 1)
      throw new HubConflictError(`${name} has more than one account. Select the account that gets the key.`);
    if (!before) this.requireRoom(app);
    let value: string;
    if ("value" in given) value = given.value;
    else {
      if (!this.hasMcpKey({ authSecretName: given.secret, url }))
        throw new HubConflictError(`This Secret is not in Vault for ${new URL(url).host}.`);
      value = await this.resolveSecretValue(given.secret, url);
    }
    // The key is the only sign of the account that each vendor gives.
    for (const other of servers()) {
      if (other.id === before?.id || !other.authSecretName) continue;
      const saved = await this.resolveSecretValue(other.authSecretName, url).catch(() => null);
      if (saved === value) throw new HubConflictError(this.sameAccountText(this.accountOfServer(other.id), name));
    }
    // The pause after a limit is for one key. A different key has its own limit.
    if (before && this.mcpLimit(before) && this.hasMcpKey(before)) {
      const { token } = await this.mcpAccess(before);
      if (token === value) throw new HubConflictError(`${name} reached its limit. Try again later.`);
    }
    const server = { name, url, catalogId: app };
    let found: McpTool[];
    try {
      found = await this.mcpClientWith(server, value).listTools();
      if (key.check) {
        const answer = await this.mcpClientWith(server, value).callTool(key.check.tool, key.check.arguments);
        // A vendor can also give the refusal as a usual result.
        if (typeof answer === "string" && key.check.refused.test(answer)) throw new McpAnswerError(answer, 401);
      }
    } catch (error) {
      logEvent("warn", "mcp.app_not_connected", { userId: this.userId, toolkit: app, ...errorFields(error) });
      let what = "did not connect. Try again.";
      if (keyRefused(key, error)) what = "refused this key. Check the key, or create a new one.";
      else if (error instanceof McpLimitError) what = "reached its limit for this key. Try again later.";
      else if (error instanceof McpAnswerError) what = "could not test this key. Check your account there.";
      throw new HubConflictError(`${name} ${what}`);
    }
    let id = before?.id;
    const save = (authSecretName: string) => {
      const server = find();
      if (before && !server) throw new HubConflictError(`${name} was disconnected.`);
      if (!server) this.requireRoom(app);
      // A refresh knows from this time that the key changed.
      const now = Math.max(Date.now(), (server?.updatedAt ?? 0) + 1);
      const values = {
        authSecretName,
        status: "connected" as const,
        limit: null,
        tools: this.reviewTools(found, [value], server?.tools as StoredMcpTool[] | undefined),
        updatedAt: now,
      };
      if (server) {
        this.db.update(mcpServers).set(values).where(eq(mcpServers.id, server.id)).run();
        this.signedInAgain(server.id, now);
      } else {
        id = `mcp_${crypto.randomUUID()}`;
        const toolPrefix = mcpToolPrefix({ id, name });
        this.insertMcpServer({ id, name, url, catalogId: app, toolPrefix, createdAt: now, ...values });
      }
      this.syncConnectedApps();
    };
    if ("secret" in given) save(given.secret);
    else {
      const { header, scheme } = key;
      const binding = { host: new URL(url).host, header, scheme };
      const taken = new Set<string>();
      for (;;) {
        const name = this.appSecretName(key, before, taken);
        try {
          const secret = { name, kind: "app" as const, vendor: null, binding, value };
          await this.saveSecretImpl(secret, () => save(name), true);
          break;
        } catch (error) {
          // Infisical has a Secret with this name that Duck Bot does not know.
          if (!(error instanceof InfisicalError) || error.status !== 409 || taken.size >= 9) throw error;
          taken.add(name);
        }
      }
    }
    return this.toMcp(this.mcpRow(id!));
  }

  /**
   * The Secret for a new key of an App. Only a key that Duck Bot saved for this App, and that no other server
   * uses, gets a new value. A Secret of the User never changes without a question.
   */
  private appSecretName(
    { secretName }: McpAppKey,
    server: McpServerRow | undefined,
    taken: ReadonlySet<string>,
  ): string {
    const mine = server?.authSecretName;
    if (mine && !taken.has(mine) && this.findSecret(mine).found?.kind === "app") {
      const users = this.db.select().from(schema.mcpServers).where(eq(schema.mcpServers.authSecretName, mine)).all();
      if (users.length === 1) return mine;
    }
    const { secrets, externalSecrets } = schema;
    const used = new Set(
      [
        ...[...taken].map((name) => ({ name })),
        ...this.db.select({ name: secrets.name }).from(secrets).all(),
        ...this.db.select({ name: externalSecrets.name }).from(externalSecrets).all(),
      ].map((r) => r.name),
    );
    let name = secretName;
    for (let n = 2; used.has(name); n += 1) name = `${secretName}_${n}`;
    return name;
  }

  /**
   * Why this App cannot get a new MCP account. Without `add`, the User wants the first one: another sign-in can finish
   * before this one, and an older client knows only one account.
   */
  private mcpAppProblem(app: string, name: string, add = false): string | null {
    if (!add && this.accountsOf(app).some((a) => a.path === "mcp")) return `${name} is already connected.`;
    return this.hasRoom(app) ? null : appAccountLimitText(name);
  }

  /** Without the address of the account: the text stays in the record of the sign-in after `Disconnect`. */
  private sameAccountText(account: AppAccountRow | undefined, app: string): string {
    return `This ${app} account is already connected${account?.name ? ` as ${account.name}` : ""}.`;
  }

  /**
   * Where a finished sign-in to an App goes (#238). `server`: the account that the User wanted to sign in to again.
   * With another account of the vendor, it must not get the place, the tools and the Bots of that one.
   */
  private placeOfMcpSignIn(
    { id, name, catalogId }: { id: string; name: string; catalogId: string },
    { subject }: VendorAccount,
    add: boolean | undefined,
  ): { problem: string } | { isOther: boolean } {
    const accounts = this.accountsOf(catalogId);
    const mine = accounts.find((a) => a.mcpServerId === id);
    const same = subject === null ? undefined : accounts.find((a) => a !== mine && a.vendorSubject === subject);
    if (same) return { problem: this.sameAccountText(same, name) };
    const isOther = !!mine?.vendorSubject && subject !== null && mine.vendorSubject !== subject;
    const problem = !mine || isOther ? this.mcpAppProblem(catalogId, name, add || isOther) : null;
    return problem ? { problem } : { isOther };
  }

  private async startMcpSignIn(
    server: { id: string; name: string; url: string; catalogId: string | null },
    surface: "web" | "app",
    challenge: McpChallenge,
    { sessionId, redirectUrl, clientMetadataUrl }: McpSignInStart,
    client?: McpClientInput | "ask",
    add?: boolean,
  ): Promise<McpSignIn | McpClientRequest | null> {
    const { id, name, url, catalogId } = server;
    // The callback finds the sign-in with the id. The random part proves that it comes from this sign-in.
    const random = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
    const secret = random.replaceAll("+", "-").replaceAll("/", "_").replace("=", "");
    const state = `${surface}.${id.slice("mcp_".length)}.${secret}`;
    const page = await startMcpSignIn(
      { serverUrl: url, challenge, state, redirectUrl, clientMetadataUrl, client },
      this.mcpOAuthOptions(),
    ).catch((error: unknown): McpClientRequest => {
      if (!(error instanceof McpClientIdError)) throw error;
      const { issuer } = error;
      return { needsClientId: true, callbackUrl: redirectUrl, issuer, clientPage: mcpClientPage(url) };
    });
    if (!page || "needsClientId" in page) return page;
    const stored: StoredMcpSignIn = { ...page.plan, state, sessionId, ownClient: client !== undefined, add };
    const sealed = await this.seal(stored, id, MCP_SIGN_IN);
    this.removeOldMcpSignIns();
    // Two sign-ins to one server have the same id. This time is different for each of them.
    const { mcpSignIns } = schema;
    const other = this.db.select().from(mcpSignIns).where(eq(mcpSignIns.id, id)).get();
    const expiresAt = Math.max(Date.now() + MCP_SIGN_IN_TTL_MS, (other?.expiresAt ?? 0) + 1);
    const values = { name, url, catalogId, status: "waiting" as const, sealed, problem: null, expiresAt };
    // The User can start a second sign-in to the same server. Only the newest one counts.
    this.db
      .insert(schema.mcpSignIns)
      .values({ id, ...values })
      .onConflictDoUpdate({ target: schema.mcpSignIns.id, set: values })
      .run();
    logEvent("info", "mcp.sign_in_started", { userId: this.userId, serverId: id });
    return { id, authorizationUrl: page.authorizationUrl, expiresAt: new Date(expiresAt).toISOString() };
  }

  /**
   * A new sign-in to a server that the User has. The row of the server does not change until the
   * sign-in is finished, so a failure or `Back` loses nothing.
   */
  async signInToMcpServer(id: string, raw: unknown, start: McpSignInStart): Promise<McpSignIn | McpClientRequest> {
    return rpc(() => this.signInToMcpServerImpl(id, raw, start));
  }

  /** The client that the User gave for this server, with the authorization server that it is for. */
  private async ownMcpClient({ id, oauth, oauthClientId }: McpServerRow): Promise<McpClientInput | undefined> {
    if (oauth === null || oauthClientId === null) return undefined;
    const { client, metadata } = await this.unseal<McpOAuthConnection>(oauth, id, MCP_OAUTH);
    return { id: client.client_id, secret: client.client_secret, issuer: metadata.issuer };
  }

  private async signInToMcpServerImpl(
    id: string,
    raw: unknown,
    start: McpSignInStart,
  ): Promise<McpSignIn | McpClientRequest> {
    const { signIn: surface, client: given } = McpSignInAgainInput.parse(raw);
    const row = this.mcpRow(id);
    if (!this.hasSignIn(row)) throw new HubConflictError("This server has no sign-in page");
    if (this.mcpLimit(row)) throw new HubConflictError(`${row.name} reached its limit. Try again later.`);
    // Only a request without a token gives the data of the sign-in.
    const client = this.mcpClientWith(row, null);
    const asked = await client.listTools().then(
      () => false,
      (error: unknown) => (error as McpError).status === 401,
    );
    const own = given === "change" ? "ask" : (given ?? (await this.ownMcpClient(row)));
    const signIn = asked ? await this.startMcpSignIn(row, surface, client.challenge, start, own) : null;
    if (signIn && "needsClientId" in signIn) return signIn;
    if (!signIn) throw new HubConflictError(`${row.name} did not connect. Try again.`);
    // `cancelMcpSignIn` knows a new server from its two equal times.
    const updatedAt = Math.max(Date.now(), row.createdAt + 1);
    const { mcpServers } = schema;
    const kept = this.db.update(mcpServers).set({ updatedAt }).where(eq(mcpServers.id, id)).returning().all();
    if (kept.length === 0) {
      // `Disconnect` came first.
      await this.cancelMcpSignIn(id);
      throw new HubConflictError("MCP server not found");
    }
    return signIn;
  }

  private removeOldMcpSignIns(): void {
    this.db.delete(schema.mcpSignIns).where(lte(schema.mcpSignIns.expiresAt, Date.now())).run();
  }

  /** A sign-in that is not here any more, and has no server, expired or was stopped. */
  async mcpSignInStatus(id: string): Promise<McpSignInStatus> {
    this.removeOldMcpSignIns();
    const row = this.db.select().from(schema.mcpSignIns).where(eq(schema.mcpSignIns.id, id)).get();
    if (row?.status === "failed") return { id, status: "failed", problem: row.problem };
    if (row) return { id, status: "waiting", problem: null };
    const server = this.db.select().from(schema.mcpServers).where(eq(schema.mcpServers.id, id)).get();
    // A server that needs a sign-in was there before this one.
    return server && this.mcpStatus(server) !== "needs-sign-in"
      ? { id, status: "connected", problem: null }
      : { id, status: "failed", problem: NOT_FINISHED };
  }

  /** The User left the page. A connection that finished in the same moment goes too, before its review. */
  async cancelMcpSignIn(id: string): Promise<void> {
    this.db.delete(schema.mcpSignIns).where(eq(schema.mcpSignIns.id, id)).run();
    const row = this.db.select().from(schema.mcpServers).where(eq(schema.mcpServers.id, id)).get();
    const reviewed = (row?.tools as McpToolReview[] | undefined)?.some((t) => t.actionClass !== null);
    // A server from before this sign-in stays.
    if (row?.oauth && !reviewed && row.createdAt === row.updatedAt) await this.removeCustomMcpServer(id);
  }

  /**
   * The answer of the authorization server. It counts one time, and only for the session that started
   * the sign-in. `sessionId` comes from the Worker, never from the callback.
   */
  async finishMcpSignIn(raw: unknown, sessionId: string): Promise<McpSignInStatus> {
    return rpc(() => this.keepAliveWhile(() => this.finishMcpSignInImpl(raw, sessionId)));
  }

  private async finishMcpSignInImpl(raw: unknown, sessionId: string): Promise<McpSignInStatus> {
    const answer = McpSignInCallback.parse(raw);
    const refused = codedError("forbidden", "This sign-in link is not valid. Start again.");
    const id = `mcp_${answer.state.split(".")[1]}`;
    const { mcpSignIns } = schema;
    const row = this.db.select().from(mcpSignIns).where(eq(mcpSignIns.id, id)).get();
    if (row?.status !== "waiting" || row.expiresAt <= Date.now()) throw refused;
    const {
      state,
      sessionId: startedBy,
      ownClient,
      add,
      ...plan
    } = await this.unseal<StoredMcpSignIn>(row.sealed, id, MCP_SIGN_IN);
    const same = timingSafeEqual(state, answer.state);
    if (!timingSafeEqual(startedBy, sessionId) || !same) throw refused;
    // From here the `state` is used. A second callback can come during the decryption.
    const mine = this.db
      .update(mcpSignIns)
      .set({ status: "finishing", sealed: null })
      .where(and(eq(mcpSignIns.id, id), eq(mcpSignIns.status, "waiting")))
      .returning({ id: mcpSignIns.id })
      .all();
    if (mine.length === 0) throw refused;
    const thisSignIn = and(eq(mcpSignIns.id, id), eq(mcpSignIns.expiresAt, row.expiresAt));
    try {
      const connection = await finishMcpSignIn(plan, answer, this.mcpOAuthOptions());
      const now = Date.now();
      const { access_token: token } = connection.tokens;
      const secrets = secretsOf(connection);
      const found = await this.mcpClientWith(row, token).listTools();
      const oauth = await this.seal(connection, id, MCP_OAUTH);
      const oauthClientId = ownClient ? connection.client.client_id : null;
      const { catalogId } = row;
      const who = catalogId ? await vendorAccount(connection, this.userId) : undefined;
      if (catalogId && who?.subject) await this.findOldVendorAccounts(catalogId);
      // The sealed value belongs to one ID. No `await` comes after this, so prepare the one of another account too.
      const otherId = `mcp_${crypto.randomUUID()}`;
      const otherOauth = who?.subject ? await this.seal(connection, otherId, MCP_OAUTH) : null;
      const server = this.findMcpRow(id);
      // `Back` deletes the row, and a newer sign-in replaces it. Then nothing is saved.
      const finished = this.db.delete(mcpSignIns).where(thisSignIn).returning({ id: mcpSignIns.id }).all();
      if (finished.length === 0) {
        // With the same client, the end of these tokens can also end the old sign-in of the server at the vendor.
        if (!server?.oauth || server.oauthClientId !== oauthClientId) this.revokeInBackground(id, connection);
        return { id, status: "failed", problem: NOT_FINISHED };
      }
      const values = {
        status: "connected" as const,
        oauth,
        oauthClientId,
        ...this.mcpTokenTimes(connection, now),
        oauthRefreshSentAt: null,
        tools: this.reviewTools(found, secrets, server?.tools as StoredMcpTool[] | undefined),
        updatedAt: now,
      };
      const fail = (problem: string): McpSignInStatus => {
        this.db
          .insert(mcpSignIns)
          .values({ ...row, status: "failed", sealed: null, problem })
          .run();
        return { id, status: "failed", problem };
      };
      const place = catalogId && who ? this.placeOfMcpSignIn({ ...row, catalogId }, who, add) : { isOther: false };
      // Two sign-ins to one App can run at the same time. Without `add`, the first one counts. Duck Bot does not revoke
      // the tokens of a refused one: at some vendors this also ends the other sign-in of the same account.
      if ("problem" in place) return fail(place.problem);
      const { name, url } = row;
      if (place.isOther) {
        const tools = this.reviewTools(found, secrets);
        const toolPrefix = mcpToolPrefix({ id: otherId, name });
        const other = { ...values, id: otherId, name, url, catalogId, toolPrefix, oauth: otherOauth, tools };
        this.insertMcpServer({ ...other, createdAt: now }, who);
        logEvent("info", "mcp.other_account_added", { userId: this.userId, serverId: otherId });
        return fail(`You signed in to a different ${name} account, so Duck Bot added it as a new one.`);
      }
      if (server) {
        this.db.update(schema.mcpServers).set(values).where(eq(schema.mcpServers.id, id)).run();
        this.signedInAgain(id, now, who);
        // A different client ID ends the old connection, also at the vendor.
        if (server.oauth && server.oauthClientId !== oauthClientId)
          this.ctx.waitUntil(
            this.unseal<McpOAuthConnection>(server.oauth, id, MCP_OAUTH).then(
              (old) => this.revokeInBackground(id, old),
              () => undefined,
            ),
          );
      } else
        this.insertMcpServer(
          { id, name, url, catalogId, toolPrefix: mcpToolPrefix(row), createdAt: now, ...values },
          who,
        );
      this.syncConnectedApps();
      logEvent("info", "mcp.sign_in_finished", { userId: this.userId, serverId: id });
      return { id, status: "connected", problem: null };
    } catch (error) {
      // A tool list can fail with the text of the server in the message. The messages of the sign-in are fixed.
      const problem = error instanceof McpSignInError ? error.message : "The server did not give its tools. Try again.";
      this.db.update(mcpSignIns).set({ status: "failed", problem }).where(thisSignIn).run();
      logEvent("warn", "mcp.sign_in_failed", { userId: this.userId, serverId: id, ...errorFields(error) });
      return { id, status: "failed", problem };
    }
  }

  async refreshCustomMcpServer(id: string): Promise<McpServerInfo> {
    return rpc(() => this.refreshCustomMcpServerImpl(id));
  }

  private async refreshCustomMcpServerImpl(id: string): Promise<McpServerInfo> {
    const before = this.mcpRow(id);
    const values: { status: McpServerRow["status"]; tools?: StoredMcpTool[] } = { status: "connected" };
    try {
      const { result, secrets } = await this.withMcpServer(id, (client) => client.listTools());
      values.tools = this.reviewTools(result, secrets, this.mcpRow(id).tools as StoredMcpTool[]);
    } catch (error) {
      const reason = error instanceof McpProblemError ? error.problem.reason : null;
      if (error instanceof HubConflictError) throw error;
      // The row shows a limit and an ended sign-in.
      if (reason === "limit" || reason === "sign-in") return this.toMcp(this.mcpRow(id));
      const { status } = ((error as Error).cause ?? error) as { status?: number };
      // The row of an App shows that it needs a key.
      if (status === 401 && mcpAppKey(this.mcpRow(id).catalogId)) return this.toMcp(this.mcpRow(id));
      values.status = status === 401 ? "needs-sign-in" : "error";
    }
    // Another call can end the sign-in, or show that the key is refused, while the list loads. This answer is then too old.
    const now = this.mcpRow(id);
    const key = mcpAppKey(now.catalogId);
    // `Disconnect` ended the sign-in.
    if (before.oauth && !now.oauth) return this.toMcp(now);
    if ((now.oauth || key) && this.mcpStatus(now) === "needs-sign-in") return this.toMcp(now);
    if (key && now.updatedAt !== before.updatedAt) return this.toMcp(now);
    this.db
      .update(schema.mcpServers)
      .set({ ...values, updatedAt: Date.now() })
      .where(eq(schema.mcpServers.id, id))
      .run();
    if (now.catalogId) this.syncConnectedApps();
    return this.toMcp(this.mcpRow(id));
  }

  /** The User confirms (or clears) the Action Class of each tool. */
  async confirmCustomMcpTools(id: string, raw: unknown): Promise<McpServerInfo> {
    return rpc(() => this.confirmCustomMcpToolsImpl(id, raw));
  }

  private async confirmCustomMcpToolsImpl(id: string, raw: unknown): Promise<McpServerInfo> {
    const input = ConfirmMcpToolsInput.parse(raw);
    const row = this.db.select().from(schema.mcpServers).where(eq(schema.mcpServers.id, id)).get();
    if (!row) throw new HubConflictError("MCP server not found");
    const saved = row.tools as StoredMcpTool[];
    // The list can change while the User looks at an old one. They must see the new definition first.
    const changed = saved.some((t) => {
      const seen = input.tools.find((c) => c.name === t.name)?.version;
      return seen !== undefined && seen !== toolVersion(t);
    });
    if (changed) throw new HubConflictError(`The tools of ${row.name} changed. Examine them again.`);
    const tools = saved.map((t) => {
      const change = input.tools.find((c) => c.name === t.name);
      return change ? { ...t, actionClass: change.actionClass } : t;
    });
    this.db.update(schema.mcpServers).set({ tools, updatedAt: Date.now() }).where(eq(schema.mcpServers.id, id)).run();
    return this.toMcp({ ...row, tools });
  }

  /**
   * `Disconnect`. The local copy goes first, so nothing at the vendor can keep it. Then Duck Bot asks the
   * vendor one time to end the sign-in, and the User does not wait for the answer.
   */
  async removeCustomMcpServer(id: string): Promise<boolean> {
    return this.endMcpSignIn(id, true);
  }

  /** `remove`: also the server and its tools. Else they stay, and no call can use them. */
  private async endMcpSignIn(id: string, remove: boolean): Promise<boolean> {
    const row = this.findMcpRow(id);
    if (!row) return false;
    let connection = row.oauth
      ? await this.unseal<McpOAuthConnection>(row.oauth, id, MCP_OAUTH).catch(() => null)
      : null;
    const last = this.findMcpRow(id);
    // A refresh can finish during the decryption.
    if (last?.oauth && oauthVersion(last) !== oauthVersion(row))
      connection = await this.unseal<McpOAuthConnection>(last.oauth, id, MCP_OAUTH).catch(() => null);
    const { mcpServers } = schema;
    if (remove) {
      this.db.delete(mcpServers).where(eq(mcpServers.id, id)).run();
      this.matchMcpAccounts();
    } else {
      const ended = { oauth: null, oauthClientId: null, oauthExpiresAt: null, oauthRenews: null, authSecretName: null };
      const values = { ...ended, oauthRefreshSentAt: null, status: "needs-sign-in" as const };
      this.db.update(mcpServers).set(values).where(eq(mcpServers.id, id)).run();
    }
    this.db.delete(schema.mcpSignIns).where(eq(schema.mcpSignIns.id, id)).run();
    if (connection) this.revokeInBackground(id, connection);
    this.syncConnectedApps();
    return true;
  }

  /** Confirmed tools of the connected MCP servers, with input schemas (`find_mcp_tools`). */
  async customMcpToolsForTurn(): Promise<McpTurnTool[]> {
    return this.confirmedMcpTools(false);
  }

  /** `ended`: also the tools of a server whose sign-in ended. A call to one tells the User to sign in. */
  private confirmedMcpTools(ended: boolean): McpTurnTool[] {
    const out: McpTurnTool[] = [];
    for (const row of this.db.select().from(schema.mcpServers).all()) {
      const status = this.mcpStatus(row);
      if (status !== "connected" && !(ended && row.oauth && status === "needs-sign-in")) continue;
      const tools = row.tools as StoredMcpTool[];
      const prefix = row.toolPrefix ?? mcpToolPrefix(row);
      const account = row.catalogId ? this.accountOfServer(row.id) : undefined;
      const label = account && this.accountsOf(account.app).length > 1 ? appAccountLabel(account, row.name) : null;
      for (const t of tools) {
        if (!t.actionClass) continue;
        out.push({
          serverId: row.id,
          serverName: row.name,
          account: label,
          onForBots: account?.onForBots ?? true,
          toolName: mcpToolName(prefix, t.name),
          name: t.name,
          description: t.description,
          actionClass: t.actionClass,
          inputSchema: t.inputSchema ?? { type: "object" },
        });
      }
    }
    return out;
  }

  /** One of these tools by its name for the Model (`use_mcp_tool`). `null` when no confirmed tool has the name. */
  async customMcpTool(toolName: string): Promise<McpToolRef | null> {
    const tool = this.confirmedMcpTools(true).find((t) => t.toolName === toolName);
    if (!tool) return null;
    const { description: _description, inputSchema: _schema, ...ref } = tool;
    return ref;
  }

  /** Call one MCP tool. The auth Secret stays here and is redacted from the result and from an error. */
  async callCustomMcpTool(
    serverId: string,
    name: string,
    args: Record<string, unknown>,
    callId: string,
    actionClass?: ActionClass,
  ): Promise<unknown> {
    const abort = new AbortController();
    this.mcpCalls.set(callId, abort);
    try {
      return await rpc(() => this.callCustomMcpToolImpl(serverId, name, args, abort.signal, actionClass));
    } finally {
      this.mcpCalls.delete(callId);
    }
  }

  async stopCustomMcpCall(callId: string): Promise<void> {
    this.mcpCalls.get(callId)?.abort();
  }

  private async callCustomMcpToolImpl(
    serverId: string,
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
    actionClass?: ActionClass,
  ): Promise<unknown> {
    const { result, secrets } = await this.withMcpServer(
      serverId,
      (client) => client.callTool(name, args, signal),
      (row) => {
        if (signal.aborted) throw new McpError("The MCP call was stopped", 499);
        const tool = (row.tools as McpToolReview[]).find((t) => t.name === name);
        if (!tool?.actionClass) throw new HubConflictError("This MCP tool is not confirmed");
        // The User can change the class after the Policy Gate decided.
        if (actionClass && tool.actionClass !== actionClass)
          throw new HubConflictError("The Action Class of this MCP tool changed");
      },
    );
    return secrets.length ? JSON.parse(redactSecrets(JSON.stringify(result ?? null), secrets)) : result;
  }

  // ------------------------------------------------------------- Skills

  async reviewBotShare(source: ShareSource, remove?: string[]) {
    return reviewShare(source, await this.secretValuesForRedaction({ complete: true }), remove);
  }

  private async safeSkillUpload({ review, files }: SkillReviewPayload): Promise<boolean> {
    if (review.source !== "upload") return true;
    try {
      const ledger = new SecretLedger();
      ledger.addAll(await this.secretValuesForRedaction({ complete: true }));
      const safe = (text: string) => safeSkillText(text, ledger);
      if (![review.name, review.description, review.slug, review.repo].every(safe)) return false;
      // At install time the saved review only has the original bytes, without previews.
      return Object.entries(files).every(([path, data]) => {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        return safe(path) && safe(new TextDecoder().decode(bytes));
      });
    } catch {
      return false;
    }
  }

  async saveSkillReview(payload: SkillReviewPayload): Promise<boolean> {
    if (!(await this.safeSkillUpload(payload))) return false;
    this.db.delete(schema.skillReviews).where(lt(schema.skillReviews.expiresAt, Date.now())).run();
    this.db
      .insert(schema.skillReviews)
      // The bytes already include every preview. Keep the SQLite row below 2 MB.
      .values({
        id: payload.review.reviewId,
        payload: {
          ...payload,
          review: { ...payload.review, files: payload.review.files.map((file) => ({ ...file, content: null })) },
        },
        expiresAt: Date.parse(payload.review.expiresAt),
      })
      .run();
    return true;
  }

  /** Take (and delete) an unexpired review: install exactly what the User reviewed. */
  async takeSkillReview(id: string): Promise<SkillReviewPayload | null> {
    const row = this.db.select().from(schema.skillReviews).where(eq(schema.skillReviews.id, id)).get();
    if (!row) return null;
    this.db.delete(schema.skillReviews).where(eq(schema.skillReviews.id, id)).run();
    const payload = row.payload as SkillReviewPayload;
    return row.expiresAt > Date.now() && (await this.safeSkillUpload(payload)) ? payload : null;
  }
  override async alarm() {
    await super.alarm();
  }

  async pauseBackup(lease: Lease) {
    pause(this.ctx.storage, lease, await this.ctx.storage.getAlarm());
  }
  async readBackup(id: string, cursor?: string) {
    return backupPage(this.ctx.storage, id, cursor);
  }
  async resumeBackup(id: string) {
    resume(this.ctx.storage, id);
  }
}

gateBackup(UserHub.prototype);
guardEvents(
  "UserHub",
  UserHub.prototype,
  ["onStart"],
  [
    "cleanAccountPictures",
    "continueComputerRemoval",
    "continueBotDeletion",
    "continueDataDownload",
    "continueAccountDeletion",
    "retrySecretAnswer",
    "checkEmailDomain",
  ],
);
