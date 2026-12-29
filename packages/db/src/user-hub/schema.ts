// SQLite schema of one `UserHub` Durable Object (one per User, name `userId`).
// Owns: built-in Vault (encrypted BYOK Keys), `request_secret` cards, Desk, push
// subscriptions, global Model Slots and Policy defaults, notification preferences, and Coding
// Agent usage snapshots (cloudflare.md "Durable Objects"). Timestamps are epoch milliseconds.
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const ms = (name: string) => integer(name, { mode: "number" });

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).notNull(),
  updatedAt: ms("updated_at").notNull(),
});

/**
 * Built-in Vault (ADR 0008): envelope encryption. Each Secret has its own data key (DEK,
 * AES-256-GCM). The DEK is wrapped with the master key from Cloudflare Secrets Store.
 * Plaintext never touches this table.
 */
export const secrets = sqliteTable(
  "secrets",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    kind: text("kind", { enum: ["model-key", "composio-key", "instabox-key", "infisical", "app", "tool"] }).notNull(),
    vendor: text("vendor"),
    /** JSON `SecretBinding` (host + header + scheme). */
    binding: text("binding", { mode: "json" }).notNull(),
    hint: text("hint").notNull(),
    ciphertext: text("ciphertext").notNull(),
    iv: text("iv").notNull(),
    wrappedKey: text("wrapped_key").notNull(),
    wrapIv: text("wrap_iv").notNull(),
    /** Master key version used to wrap the DEK (for rotation). */
    keyVersion: integer("key_version").default(1).notNull(),
    /** `YYYY-MM-DD` of the last use, in the time zone of the User. Never more than this date. */
    lastUsedOn: text("last_used_on"),
    createdAt: ms("created_at").notNull(),
    updatedAt: ms("updated_at").notNull(),
  },
  (t) => [uniqueIndex("secrets_name_uq").on(t.name)],
);

export const secretRequests = sqliteTable("secret_requests", {
  id: text("id").primaryKey(),
  botId: text("bot_id").notNull(),
  name: text("name").notNull(),
  kind: text("kind").notNull(),
  vendor: text("vendor"),
  binding: text("binding", { mode: "json" }).notNull(),
  purpose: text("purpose").notNull(),
  status: text("status", { enum: ["pending", "saved", "cancelled"] }).notNull(),
  createdAt: ms("created_at").notNull(),
  resolvedAt: ms("resolved_at"),
});

export const deskItems = sqliteTable(
  "desk_items",
  {
    id: text("id").primaryKey(),
    type: text("type", {
      enum: [
        "approval",
        "secret-request",
        "missed-run",
        "profile-proposal",
        "usage-warning",
        "routine",
        "channel-reply",
        "dreaming",
        "data-download",
      ],
    }).notNull(),
    botId: text("bot_id").notNull(),
    refId: text("ref_id").notNull(),
    title: text("title").notNull(),
    body: text("body").default("").notNull(),
    state: text("state", { enum: ["open", "resolved", "expired"] })
      .default("open")
      .notNull(),
    /** JSON `Record<string, string>`: plain card data (DeskItem.meta). */
    meta: text("meta", { mode: "json" }).default({}).notNull(),
    /** `Got it`: hidden from Desk. */
    dismissedAt: ms("dismissed_at"),
    /** First time a notification went out for this item (never twice). */
    notifiedAt: ms("notified_at"),
    createdAt: ms("created_at").notNull(),
    updatedAt: ms("updated_at").notNull(),
  },
  (t) => [index("desk_state_idx").on(t.state), uniqueIndex("desk_type_ref_uq").on(t.type, t.refId)],
);

export const pushSubscriptions = sqliteTable(
  "push_subscriptions",
  {
    id: text("id").primaryKey(),
    surface: text("surface", { enum: ["web", "desktop", "mobile"] }).notNull(),
    /** Web Push endpoint or FCM token. Not a Secret value, but never logged. */
    endpoint: text("endpoint").notNull(),
    keys: text("keys", { mode: "json" }),
    /** The sign-in that saved it last. Null: saved before this column (#226). */
    sessionId: text("session_id"),
    /** The switch of the device (#232). An off device keeps its registration, so another device can turn it on. */
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    /** The browser or the phone refuses notifications. Only the device itself can tell. */
    blocked: integer("blocked", { mode: "boolean" }).notNull().default(false),
    createdAt: ms("created_at").notNull(),
  },
  (t) => [uniqueIndex("push_endpoint_uq").on(t.endpoint)],
);

export const codingAgentUsage = sqliteTable(
  "coding_agent_usage",
  {
    desktopId: text("desktop_id").notNull(),
    agent: text("agent", { enum: ["claude-code", "codex", "agy", "opencode"] }).notNull(),
    fiveHourPercent: integer("five_hour_percent"),
    sevenDayPercent: integer("seven_day_percent"),
    fiveHourResetsAt: ms("five_hour_resets_at"),
    sevenDayResetsAt: ms("seven_day_resets_at"),
    checkedAt: ms("checked_at").notNull(),
  },
  (t) => [uniqueIndex("coding_agent_usage_uq").on(t.desktopId, t.agent)],
);

/** Model vendors the User added (Settings `Models`). Keys live in `secrets` (kind `model-key`). */
export const vendors = sqliteTable("vendors", {
  vendor: text("vendor").primaryKey(),
  baseUrl: text("base_url"),
  /** JSON `{ id, enabled }[]`. */
  models: text("models", { mode: "json" }).notNull(),
  createdAt: ms("created_at").notNull(),
  updatedAt: ms("updated_at").notNull(),
});

/**
 * Custom providers (M36-5), beside `vendors`: older code cannot read an unknown vendor there. `keyName` is the name of
 * the key in Vault. A different host gets a new name, so a key can never have the host of an earlier key.
 */
export const customProviders = sqliteTable("custom_providers", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  baseUrl: text("base_url").notNull(),
  keyName: text("key_name").notNull(),
  /** JSON `{ id, enabled, effort? }[]`, with the Model IDs of the provider. */
  models: text("models", { mode: "json" }).notNull(),
  createdAt: ms("created_at").notNull(),
  updatedAt: ms("updated_at").notNull(),
});

/**
 * One account of an App (#225). Composio has the tokens of its accounts. For `mcp`, the row in `mcp_servers` says how
 * the account connects: `oauth` (a sign-in) or `authSecretName` (a key of the User in Vault).
 */
export const appAccounts = sqliteTable(
  "app_accounts",
  {
    id: text("id").primaryKey(),
    /** App of the catalog, for example `gmail`. */
    app: text("app").notNull(),
    path: text("path", { enum: ["composio", "mcp"] }).notNull(),
    /** The name from the User. Null: they gave none. */
    name: text("name"),
    /** Who signed in, as the vendor says it, for example an email address. Personal data and untrusted text: never log it. */
    identity: text("identity"),
    /** Only for `mcp`: SHA-256 of the account at the vendor, from its ID token. Null: the vendor gave no stable identity (#238). */
    vendorSubject: text("vendor_subject"),
    /** Null for `mcp`: the row in `mcp_servers` has the status. */
    status: text("status", { enum: ["connected", "needs-sign-in", "error"] }),
    /** The one Composio account that calls can use. Null: no sign-in finished. */
    composioAccountId: text("composio_account_id"),
    /** JSON `string[]`: Composio accounts of the sign-ins that Duck Bot started and that did not finish. The newest is last. */
    signIns: text("sign_ins", { mode: "json" }).$type<string[]>().default([]).notNull(),
    /** JSON `string[]`: earlier Composio accounts and sign-ins. No call uses them. `Disconnect` deletes them at Composio. */
    unused: text("unused", { mode: "json" }).$type<string[]>().default([]).notNull(),
    mcpServerId: text("mcp_server_id"),
    /** False for each account after the first one: a Bot uses it only after a choice of the User for that Bot. */
    onForBots: integer("on_for_bots", { mode: "boolean" }).default(true).notNull(),
    connectedAt: ms("connected_at"),
    createdAt: ms("created_at").notNull(),
    updatedAt: ms("updated_at").notNull(),
  },
  (t) => [
    index("app_accounts_app_idx").on(t.app),
    uniqueIndex("app_accounts_composio_uq").on(t.composioAccountId),
    uniqueIndex("app_accounts_mcp_uq").on(t.mcpServerId),
  ],
);

/** Before #225. `0014_app_accounts` copied it to `app_accounts`. Only a rollback reads it, and nothing writes it. */
export const apps = sqliteTable("apps", {
  toolkit: text("toolkit").primaryKey(),
  name: text("name").notNull(),
  status: text("status", { enum: ["connected", "needs-sign-in", "error"] }).notNull(),
  connectedAccountId: text("connected_account_id"),
  accountLabel: text("account_label"),
  connectedAt: ms("connected_at"),
  updatedAt: ms("updated_at").notNull(),
});

/** Custom HTTPS MCP servers with per-tool, User-confirmed Action Classes. */
export const mcpServers = sqliteTable(
  "mcp_servers",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    url: text("url").notNull(),
    /** App of the catalog (`app-mcp.ts`). Null: the User added the address (#224). */
    catalogId: text("catalog_id"),
    status: text("status", { enum: ["connected", "needs-sign-in", "error"] }).notNull(),
    authSecretName: text("auth_secret_name"),
    /** OAuth tokens and client of this server, sealed (`SealedSecret`). Null: it has no sign-in (#199). */
    oauth: text("oauth", { mode: "json" }),
    /** The client ID that the User made at the vendor. Its secret is in `oauth`. Null: Duck Bot registered itself (#229). */
    oauthClientId: text("oauth_client_id"),
    /** The access token stops at this time. Null: the server gave no time. */
    oauthExpiresAt: ms("oauth_expires_at"),
    /** `false`: the server gave no refresh token, so the sign-in ends with the access token. Null: not known (#205). */
    oauthRenews: integer("oauth_renews", { mode: "boolean" }),
    /**
     * A refresh was sent, and its answer is not saved. After a restart nobody knows if the server used
     * the refresh token, so the sign-in ends: an old refresh token never goes out two times.
     */
    oauthRefreshSentAt: ms("oauth_refresh_sent_at"),
    /** JSON `{ until, resetsAt }`: the vendor reported a limit. No call before `until`. `resetsAt`: null when the vendor gave no time. */
    limit: text("vendor_limit", { mode: "json" }),
    /** Start of each tool name of this server. It never changes. Null only until the next start (#195). */
    toolPrefix: text("tool_prefix"),
    /** JSON `McpToolReview[]` plus input schemas. */
    tools: text("tools", { mode: "json" }).notNull(),
    createdAt: ms("created_at").notNull(),
    updatedAt: ms("updated_at").notNull(),
  },
  (t) => [uniqueIndex("mcp_servers_tool_prefix_uq").on(t.toolPrefix)],
);

/**
 * MCP sign-ins that did not finish (#199). A row is not a connection: the server gets its row in
 * `mcp_servers`, with the same id, only after the sign-in. An old row is deleted.
 */
export const mcpSignIns = sqliteTable("mcp_sign_ins", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  url: text("url").notNull(),
  /** The new server gets it. Null: not an App of the catalog. */
  catalogId: text("catalog_id"),
  /** `finishing`: the one callback that counts is here. */
  status: text("status", { enum: ["waiting", "finishing", "failed"] }).notNull(),
  /** `state`, browser session, PKCE verifier and OAuth client, sealed (`SealedSecret`). Null after its one use. */
  sealed: text("sealed", { mode: "json" }),
  /** A fixed sentence for the User. */
  problem: text("problem"),
  expiresAt: ms("expires_at").notNull(),
});

/** Secrets stored in the User's Infisical. Metadata only: the value never touches this DO. */
export const externalSecrets = sqliteTable(
  "external_secrets",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    backend: text("backend", { enum: ["infisical"] }).notNull(),
    kind: text("kind").notNull(),
    vendor: text("vendor"),
    binding: text("binding", { mode: "json" }).notNull(),
    hint: text("hint").notNull(),
    /** Place of the value: address, project, environment and folder (`infisicalSource`). */
    source: text("source"),
    lastUsedOn: text("last_used_on"),
    createdAt: ms("created_at").notNull(),
    updatedAt: ms("updated_at").notNull(),
  },
  (t) => [uniqueIndex("external_secrets_name_uq").on(t.name)],
);

/** Skill review payloads shown before install or update (expire after 1 hour). */
export const skillReviews = sqliteTable("skill_reviews", {
  id: text("id").primaryKey(),
  /** JSON review plus file contents to install exactly what the User reviewed. */
  payload: text("payload", { mode: "json" }).notNull(),
  expiresAt: ms("expires_at").notNull(),
});

// ---------------------------------------------------------------------------------------------
// M5 Shared User Memory: one Profile for all Bots, plus Long-term Memories marked shared.
// ---------------------------------------------------------------------------------------------

/** The shared Profile. Every Bot reads it before a turn; Bots write it through Profile changes. */
export const sharedProfile = sqliteTable("shared_profile", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedByBotId: text("updated_by_bot_id").notNull(),
  updatedAt: integer("updated_at", { mode: "number" }).notNull(),
});

/** Long-term Memories that the User marked shared (copy; the owning Bot keeps the original). */
export const sharedMemories = sqliteTable("shared_memories", {
  /** `<botId>:<memoryId>`. */
  id: text("id").primaryKey(),
  botId: text("bot_id").notNull(),
  memoryId: text("memory_id").notNull(),
  content: text("content").notNull(),
  updatedAt: integer("updated_at", { mode: "number" }).notNull(),
});

/**
 * Bots in deletion (M23). One row until every step is done, so a crash or a failed step continues
 * from `step` (packages/harness/src/bot/bot-deletion.ts). Ids only, no private data.
 */
export const botDeletions = sqliteTable("bot_deletions", {
  botId: text("bot_id").primaryKey(),
  /** The step to run next. */
  step: text("step").notNull(),
  /** Failed attempts of this step, for the retry delay. */
  attempts: integer("attempts").default(0).notNull(),
  /** `agents` schedule id of the alarm that continues the work. */
  scheduleId: text("schedule_id"),
  startedAt: ms("started_at").notNull(),
});

/**
 * `Delete account` (M42): no row, or one row from the first write until the User keeps the account. A crash or a failed
 * step continues from `step` (packages/harness/src/account/account-deletion.ts). While the row exists, the account is
 * stopped, also after the last step.
 */
export const accountDeletion = sqliteTable("account_deletion", {
  id: text("id", { enum: ["account"] }).primaryKey(),
  /** The step to run next, or `stopped` after the last one. */
  step: text("step").notNull(),
  /** Failed attempts of this step, for the retry delay. */
  attempts: integer("attempts").default(0).notNull(),
  /** `agents` schedule id of the alarm that continues the work. */
  scheduleId: text("schedule_id"),
  startedAt: ms("started_at").notNull(),
  /** The final date. */
  deleteAt: ms("delete_at").notNull(),
  /** Set before the email goes out, so that a restart cannot send a second one. */
  emailedAt: ms("emailed_at"),
});

// ---------------------------------------------------------------------------------------------
// `Download your data` (M42). Places and sizes only: the content is in R2 (`dataDownloadFolder`).
// ---------------------------------------------------------------------------------------------

/** One row for each file, until its R2 objects are gone (packages/harness/src/data-download/). */
export const dataDownloads = sqliteTable("data_downloads", {
  id: text("id").primaryKey(),
  /** `removed`: stopped, too old, or replaced. The row goes away after the objects. */
  status: text("status", { enum: ["preparing", "ready", "failed", "removed"] }).notNull(),
  /** JSON `Source[]`: what to collect, in this order. Null: not planned yet. */
  plan: text("plan", { mode: "json" }),
  /** JSON `Position`: the next step. */
  position: text("position", { mode: "json" }).notNull(),
  /** Upload in parts that is open now. */
  uploadId: text("upload_id"),
  /** Bytes of the complete file. */
  size: integer("size"),
  /** R2 can still have objects of this download. */
  hasObjects: integer("has_objects", { mode: "boolean" }).default(true).notNull(),
  /** Failed attempts of this step. */
  attempts: integer("attempts").default(0).notNull(),
  /** `agents` schedule id of the alarm that continues the work. */
  scheduleId: text("schedule_id"),
  createdAt: ms("created_at").notNull(),
  expiresAt: ms("expires_at"),
});

/** One file inside the ZIP file. */
export const dataDownloadEntries = sqliteTable(
  "data_download_entries",
  {
    downloadId: text("download_id").notNull(),
    seq: integer("seq").notNull(),
    path: text("path").notNull(),
    crc: integer("crc").notNull(),
    size: integer("size").notNull(),
    /** Number of records. Null: not a list. */
    records: integer("records"),
    /** The content is in the objects `firstPiece`, `firstPiece + 1`, and so on. */
    firstPiece: integer("first_piece").notNull(),
    /** JSON `number[]`: bytes of each object. */
    pieces: text("pieces", { mode: "json" }).$type<number[]>().notNull(),
  },
  (t) => [uniqueIndex("data_download_entries_uq").on(t.downloadId, t.seq)],
);

/** Parts of the upload that R2 has. */
export const dataDownloadParts = sqliteTable(
  "data_download_parts",
  {
    downloadId: text("download_id").notNull(),
    part: integer("part").notNull(),
    etag: text("etag").notNull(),
  },
  (t) => [uniqueIndex("data_download_parts_uq").on(t.downloadId, t.part)],
);
