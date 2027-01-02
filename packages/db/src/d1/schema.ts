// D1 holds only cross-entity directory data (cloudflare.md "Data Placement"): auth tables, the
// `bots` directory, Desktops and Pairing codes (hashes only), Computers, installed Skill
// metadata, and (Phase 2) Groups and Channels. Per-Bot and per-User state lives in DO SQLite
// (see ../bot-agent and ../user-hub). Each private row belongs to one User (ADR 0006).
import { sql } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "./auth-schema";

export * from "./auth-schema";
export * from "./oauth-schema";

const now = sql`(cast(unixepoch('subsecond') * 1000 as integer))`;
const userId = () =>
  text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });

/**
 * Sidebar summary of one conversation. Only its owner (`BotAgent`, `GroupDO`, `ChannelDO`) writes it
 * (packages/harness/src/surfaces/conversation.ts). The text is User content: never log it.
 */
const conversationSummary = () => ({
  lastMessageText: text("last_message_text"),
  lastMessageAt: integer("last_message_at", { mode: "timestamp_ms" }),
  unreadCount: integer("unread_count").default(0).notNull(),
  /** Read position of the User. Null: the owner did not write this summary yet. */
  readAt: integer("read_at", { mode: "timestamp_ms" }),
});

export const bots = sqliteTable(
  "bots",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    copyOf: text("copy_of"),
    role: text("role", { enum: ["chief-of-staff", "specialist"] }).notNull(),
    description: text("description").default("").notNull(),
    status: text("status", { enum: ["active", "paused"] })
      .default("active")
      .notNull(),
    /** Bot Tint of the bubbles in Groups and Channels. Null only for a Bot that an old server version made. */
    tint: text("tint", {
      enum: ["chief-of-staff", "research-bot", "code-bot", "blue", "violet", "pink", "cyan", "yellow"],
    }),
    /** M5: `duckvatar` character (`chief-of-staff`, `code-bot`, `research-bot`). */
    character: text("character", { enum: ["chief-of-staff", "code-bot", "research-bot"] })
      .default("chief-of-staff")
      .notNull(),
    /** Set when a deletion starts. Every lookup skips the Bot from then on; the row goes last. */
    deletingAt: integer("deleting_at", { mode: "timestamp_ms" }),
    ...conversationSummary(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).default(now).notNull(),
  },
  (t) => [
    uniqueIndex("bots_user_copy_uq").on(t.userId, t.copyOf),
    uniqueIndex("bots_user_slug_uq").on(t.userId, t.slug),
    index("bots_user_idx").on(t.userId),
  ],
);

/** Null: an earlier server version made the row. The next list of the computers gives it a color (`computer-color.ts`). */
const computerColor = () =>
  text("color", { enum: ["violet", "cyan", "orange", "green", "pink", "yellow", "blue", "gray"] });

export const desktops = sqliteTable(
  "desktops",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    name: text("name").notNull(),
    platform: text("platform", { enum: ["macos", "windows", "linux"] }).notNull(),
    /** SHA-256 of the Ed25519 public key (hashes only in D1). */
    publicKeyHash: text("public_key_hash").notNull(),
    color: computerColor(),
    disabledAgents: text("disabled_agents").default("{}").notNull(),
    customName: integer("custom_name", { mode: "boolean" }).notNull().default(false),
    pairedAt: integer("paired_at", { mode: "timestamp_ms" }).default(now).notNull(),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
    lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("desktops_user_idx").on(t.userId)],
);

export const pairingCodes = sqliteTable(
  "pairing_codes",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    /** SHA-256 of the 8-character code. */
    codeHash: text("code_hash").notNull().unique(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    usedAt: integer("used_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).default(now).notNull(),
  },
  (t) => [index("pairing_codes_user_idx").on(t.userId)],
);

export const computers = sqliteTable(
  "computers",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    provider: text("provider", { enum: ["instabox"] }).notNull(),
    account: text("account").default("PRIMARY").notNull(),
    folder: text("folder").default("work").notNull(),
    folders: text("folders"),
    folderRevision: integer("folder_revision").default(0).notNull(),
    externalId: text("external_id").notNull(),
    name: text("name").notNull(),
    color: computerColor(),
    disabledAgents: text("disabled_agents").default("{}").notNull(),
    status: text("status", { enum: ["running", "paused", "creating", "error"] }).notNull(),
    autoPauseMinutes: integer("auto_pause_minutes").default(30).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).default(now).notNull(),
  },
  (t) => [index("computers_user_idx").on(t.userId), uniqueIndex("computers_account_idx").on(t.userId, t.account)],
);

export const skills = sqliteTable(
  "skills",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description").default("").notNull(),
    source: text("source", { enum: ["github", "skills.sh", "upload"] }).notNull(),
    repo: text("repo").notNull(),
    path: text("path").default("").notNull(),
    /** Branch, tag, or commit for updates. Null: the default branch. */
    ref: text("ref"),
    /** The Catalog version selected at installation or update. */
    catalogId: text("catalog_id"),
    commitSha: text("commit_sha").notNull(),
    /** R2 key prefix of the pinned files. */
    r2Prefix: text("r2_prefix").notNull(),
    /** JSON: `{ path, size, isScript }[]`. */
    files: text("files", { mode: "json" }).notNull(),
    /** JSON: `ActionClass[]`. */
    actionClasses: text("action_classes", { mode: "json" }).notNull(),
    installedAt: integer("installed_at", { mode: "timestamp_ms" }).default(now).notNull(),
  },
  (t) => [uniqueIndex("skills_user_slug_uq").on(t.userId, t.slug)],
);

// ---------------------------------------------------------------------------------------------
// Phase 2 (M6): Groups and Channels. One User, multiple Bots.
// ---------------------------------------------------------------------------------------------

export const groups = sqliteTable(
  "groups",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    name: text("name").notNull(),
    leadBotId: text("lead_bot_id").references(() => bots.id, { onDelete: "set null" }),
    responderMode: text("responder_mode", { enum: ["lead", "auto", "all", "mention"] })
      .default("lead")
      .notNull(),
    roundLimit: integer("round_limit").default(6).notNull(),
    archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
    ...conversationSummary(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).default(now).notNull(),
  },
  (t) => [index("groups_user_idx").on(t.userId)],
);

/**
 * Copy of the open Approvals of each Bot, so the sidebar can show `Needs your Approval` without a call
 * to each Bot. The `ApprovalStore` is the truth: `BotAgent` replaces its rows after each change, and a
 * reader ignores a row past `expires_at`. No Approval content.
 */
export const openApprovals = sqliteTable(
  "open_approvals",
  {
    approvalId: text("approval_id").primaryKey(),
    userId: userId(),
    /** The Bot that asks. */
    botId: text("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    /** Group, Channel, or other Bot that shows the card. Null: the chat of the Bot. */
    shownIn: text("shown_in"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("open_approvals_user_idx").on(t.userId), index("open_approvals_bot_idx").on(t.botId)],
);

export const groupMembers = sqliteTable(
  "group_members",
  {
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    botId: text("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.botId] })],
);

export const channels = sqliteTable(
  "channels",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description").default("").notNull(),
    archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
    ...conversationSummary(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).default(now).notNull(),
  },
  (t) => [uniqueIndex("channels_user_slug_uq").on(t.userId, t.slug)],
);

export const channelMembers = sqliteTable(
  "channel_members",
  {
    channelId: text("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    botId: text("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    /** JSON `ChannelTriggerKind[]`: Channel Triggers that wake this Bot. */
    subscriptions: text("subscriptions", { mode: "json" }).default("[]").notNull(),
  },
  (t) => [primaryKey({ columns: [t.channelId, t.botId] })],
);

/**
 * M6: static read-only reports on R2 behind a revocable link. Only the SHA-256 of the link token
 * is stored. Revoking deletes the R2 object and the link answers 404.
 */
export const reports = sqliteTable(
  "reports",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    botId: text("bot_id").notNull(),
    title: text("title").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    r2Key: text("r2_key").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).default(now).notNull(),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("reports_user_idx").on(t.userId)],
);

/**
 * Desktop Pairing by code (bridge-protocol.md §3.3). The Desktop starts it without a session, so
 * `user_id` is set only when the User confirms the code on web. Only the code hash is stored.
 */
export const desktopPairings = sqliteTable(
  "desktop_pairings",
  {
    id: text("id").primaryKey(),
    codeHash: text("code_hash").notNull().unique(),
    /** Ed25519 public key (base64url). Public data; moves to the `DesktopRelay` DO at confirm. */
    publicKey: text("public_key").notNull(),
    name: text("name").notNull(),
    platform: text("platform", { enum: ["macos", "windows", "linux"] }).notNull(),
    appVersion: text("app_version").notNull(),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    desktopId: text("desktop_id"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    confirmedAt: integer("confirmed_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).default(now).notNull(),
  },
  (t) => [index("desktop_pairings_expires_idx").on(t.expiresAt)],
);

// ------------------------------------------------------------------- M8 Email Surface

/**
 * One row per User: the address handle (`<bot>.<handle>@<domain>`) and the extra senders whose
 * mail a Bot accepts (the account email is always allowed). Handles are unique on the domain.
 */
export const emailSettings = sqliteTable(
  "email_settings",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    handle: text("handle").notNull(),
    resendHook: text("resend_hook"),
    emailDomain: text("email_domain"),
    /** JSON array of lowercase addresses. */
    allowedSenders: text("allowed_senders", { mode: "json" }).$type<string[]>().notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).default(now).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(now).notNull(),
  },
  (t) => [
    uniqueIndex("email_settings_handle_uq").on(t.handle),
    uniqueIndex("email_settings_resend_hook_uq").on(t.resendHook),
    uniqueIndex("email_settings_domain_uq").on(t.emailDomain),
  ],
);

/** One email conversation of one Bot. All its mail runs in one Bot thread (`threadId`). */
export const emailThreads = sqliteTable(
  "email_threads",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    botId: text("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    /** Bot chat thread that holds the conversation (history across turns). */
    threadId: text("thread_id").notNull(),
    subject: text("subject").notNull(),
    /** The other party (lowercase address). */
    counterpart: text("counterpart").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).default(now).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).default(now).notNull(),
  },
  (t) => [index("email_threads_user_bot_idx").on(t.userId, t.botId)],
);

/**
 * Message ids seen or sent in a thread (normalized: lowercase, no angle brackets). Threading
 * matches `In-Reply-To` / `References` against these. Metadata only: never the body.
 * One email to two Bots has one row in the thread of each Bot.
 */
export const emailMessages = sqliteTable(
  "email_messages",
  {
    userId: userId(),
    messageId: text("message_id").notNull(),
    emailThreadId: text("email_thread_id")
      .notNull()
      .references(() => emailThreads.id, { onDelete: "cascade" }),
    direction: text("direction", { enum: ["in", "out"] }).notNull(),
    /** JSON array of ancestor ids (for the `References` of a reply). */
    references: text("references", { mode: "json" }).$type<string[]>().notNull(),
    /**
     * The Run of an inbound email. The next delivery uses the same id, and the Bot starts it one time.
     * Null: an outbound email, or an inbound email from before this column. It never starts work.
     */
    runId: text("run_id"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).default(now).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.messageId, t.emailThreadId] }),
    index("email_messages_thread_idx").on(t.emailThreadId),
    // The Worker from before `run_id` runs for a short time after the migration. This keeps its duplicate check.
    uniqueIndex("email_messages_no_run_uq")
      .on(t.userId, t.messageId)
      .where(sql`run_id IS NULL AND direction = 'in'`),
  ],
);

/** A retry survives the last alarm of the UserHub. The User row is already gone. */
export const pendingHubRemoval = sqliteTable("pending_hub_removal", {
  userId: text("user_id").primaryKey(),
});

/** Stop sharing deletes the snapshot. Deleting a Bot also deletes its link. */
export const botShares = sqliteTable("bot_shares", {
  id: text("id").primaryKey(),
  botId: text("bot_id")
    .notNull()
    .unique()
    .references(() => bots.id, { onDelete: "cascade" }),
  snapshot: text("snapshot").notNull(),
  copies: integer("copies").notNull().default(0),
});

/** One UTC day per active User. No content (ADR 0017). */
export const adminActivity = sqliteTable("admin_activity", { userId: userId(), date: text("date").notNull() }, (t) => [
  primaryKey({ columns: [t.userId, t.date] }),
  index("admin_activity_date").on(t.date),
]);

/** The digest distinguishes retries without saving a client-supplied Run ID. */
export const adminRuns = sqliteTable(
  "admin_runs",
  {
    userId: userId(),
    digest: text("digest").notNull(),
    origin: text("origin"),
    reason: text("reason"),
    date: text("date").notNull(),
    failed: integer("failed", { mode: "boolean" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.digest] }), index("admin_runs_date").on(t.date)],
);

/** Service data. The owner selects a fixed version and saves its checks. No User files. */
export const skillCatalog = sqliteTable(
  "skill_catalog",
  {
    id: text("id").primaryKey(),
    repo: text("repo").notNull(),
    path: text("path").notNull(),
    commitSha: text("commit_sha").notNull(),
    status: text("status", { enum: ["draft", "live", "off", "stopped"] }).notNull(),
    revision: integer("revision").notNull(),
    safeAfterStop: integer("safe_after_stop", { mode: "boolean" }).default(false).notNull(),
    metadata: text("metadata", { mode: "json" }).notNull(),
  },
  (t) => [uniqueIndex("skill_catalog_version").on(t.repo, t.path, t.commitSha)],
);

/** A stop covers all commits in a repository folder except versions published as safe after this stop. */
export const skillStops = sqliteTable(
  "skill_stops",
  {
    repo: text("repo").notNull(),
    path: text("path").notNull(),
    reason: text("reason").notNull(),
    previousReason: text("previous_reason"),
  },
  (t) => [primaryKey({ columns: [t.repo, t.path] })],
);

/** Only fixed labels and public catalog identifiers can enter these counts. */
export const adminFeatures = sqliteTable(
  "admin_features",
  {
    userId: userId(),
    date: text("date").notNull(),
    feature: text("feature").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.date, t.feature] }), index("admin_features_date").on(t.date)],
);

export const adminApps = sqliteTable(
  "admin_apps",
  {
    userId: userId(),
    toolkit: text("toolkit").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.toolkit] })],
);

export const adminSkillEvents = sqliteTable(
  "admin_skill_events",
  {
    userId: userId(),
    catalogId: text("catalog_id").notNull(),
    action: text("action", { enum: ["added", "removed", "used"] }).notNull(),
    date: text("date").notNull(),
    digest: text("digest").default("").notNull(),
    failed: integer("failed", { mode: "boolean" }).default(false).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.catalogId, t.action, t.digest] }),
    index("admin_skill_catalog").on(t.catalogId, t.action, t.date),
  ],
);

export const catalogSettings = sqliteTable("catalog_settings", {
  id: integer("id").primaryKey(),
  counted: integer("counted", { mode: "boolean" }).notNull(),
});

/** One latest timing per service. No account or content (ADR 0017). */
export const adminHealth = sqliteTable("admin_health", {
  service: text("service").primaryKey(),
  measuredAt: integer("measured_at").notNull(),
  duration: integer("duration").notNull(),
});

/** Only drafts change. A published row contains the Shared Bot snapshot and public card. */
export const readyBots = sqliteTable(
  "ready_bots",
  {
    revision: text("revision").primaryKey(),
    id: text("id").notNull(),
    version: integer("version").notNull(),
    draft: text("draft").notNull(),
    test: text("test"),
    publication: text("publication"),
    off: integer("off", { mode: "boolean" }).default(false).notNull(),
  },
  (t) => [uniqueIndex("ready_bot_version").on(t.id, t.version)],
);

/** First Add, last use and first removal across all versions and copies. */
export const adminBotCounts = sqliteTable(
  "admin_bot_counts",
  {
    userId: userId(),
    catalogId: text("catalog_id").notNull(),
    added: text("added").notNull(),
    used: text("used"),
    removed: text("removed"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.catalogId] }), index("admin_bot_added").on(t.added, t.catalogId)],
);

/** M27-2: Telegram Surface routing and one-account-per-User uniqueness. No tokens or contacts. */
export const telegramConnections = sqliteTable(
  "telegram_connections",
  {
    userId: text("user_id")
      .primaryKey()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    hookId: text("hook_id").notNull(),
    telegramBotId: text("telegram_bot_id").notNull(),
    telegramUserId: text("telegram_user_id"),
    createdAt: integer("created_at").notNull(),
    linkedAt: integer("linked_at"),
  },
  (t) => [
    uniqueIndex("telegram_connections_hook_id_uq").on(t.hookId),
    uniqueIndex("telegram_connections_bot_id_uq").on(t.telegramBotId),
    uniqueIndex("telegram_connections_user_id_uq").on(t.telegramUserId),
  ],
);
