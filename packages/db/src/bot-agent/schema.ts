// SQLite schema of one `BotAgent` Durable Object (one per Bot, name `userId:botId`).
// Owns: chat threads and messages, Profile, Activity Log, Long-term Memory, Memory Changelog,
// Routines, Triggers, Runs, Missed Runs, Approvals, Tasks, Usage, and Bot settings
// (cloudflare.md "Durable Objects"). Timestamps are epoch milliseconds.
//
// Tables from the `agents` SDK (`cf_agents_*`) live in the same database; never touch them.
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const ms = (name: string) => integer(name, { mode: "number" });

/** Single-row-per-key settings (BotSettings JSON, Heartbeat state, and so on). */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).notNull(),
  updatedAt: ms("updated_at").notNull(),
});

export const threads = sqliteTable("threads", {
  id: text("id").primaryKey(),
  title: text("title"),
  createdAt: ms("created_at").notNull(),
  updatedAt: ms("updated_at").notNull(),
});

export const messages = sqliteTable(
  "messages",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id").notNull(),
    role: text("role", { enum: ["user", "assistant", "system"] }).notNull(),
    /** JSON `MessagePart[]` (@duckbot/domain). Secret values are redacted before storage. */
    parts: text("parts", { mode: "json" }).notNull(),
    kind: text("kind", { enum: ["normal", "intro"] })
      .default("normal")
      .notNull(),
    runId: text("run_id"),
    seq: integer("seq").notNull(),
    createdAt: ms("created_at").notNull(),
    /** `waiting` = sent while the Bot works and not read yet (steer). */
    delivery: text("delivery", { enum: ["sent", "waiting"] })
      .default("sent")
      .notNull(),
  },
  (t) => [index("messages_thread_seq_idx").on(t.threadId, t.seq)],
);

/** One Reaction for each author and message. A row can be older than its message: the reply can still stream. */
export const reactions = sqliteTable(
  "reactions",
  {
    messageId: text("message_id").notNull(),
    author: text("author", { enum: ["user", "bot"] }).notNull(),
    emoji: text("emoji").notNull(),
    createdAt: ms("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.author] })],
);

/** Pictures that the Bot makes with its Image Model (M37). Only facts: the data of a picture is in R2. */
export const pictures = sqliteTable(
  "pictures",
  {
    id: text("id").primaryKey(),
    /** The Turn that made it. */
    runId: text("run_id").notNull(),
    /** The first Turn of the answer. A Turn that continues after an Approval has the same answer. */
    answerId: text("answer_id").notNull(),
    toolCallId: text("tool_call_id").notNull(),
    /** From 0, in the answer. */
    position: integer("position").notNull(),
    /** The Bot, the Group, or the Channel that has the files. */
    ownerId: text("owner_id").notNull(),
    state: text("state", { enum: ["making", "ready", "failed", "refused", "no_model"] }).notNull(),
    /** Each call to the vendor counts one. */
    attempt: integer("attempt").notNull(),
    /** Redacted. */
    prompt: text("prompt").notNull(),
    /** An edit: the file that the vendor gets with the description. */
    sourceFileId: text("source_file_id"),
    /** The frame. */
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    vendor: text("vendor"),
    /** JSON `MadePictureFile`. */
    file: text("file", { mode: "json" }),
    message: text("message"),
    createdAt: ms("created_at").notNull(),
    updatedAt: ms("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("pictures_answer_idx").on(t.answerId, t.position),
    index("pictures_run_idx").on(t.runId),
    index("pictures_state_idx").on(t.state),
  ],
);

export const profileEntries = sqliteTable("profile_entries", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: ms("updated_at").notNull(),
});

export const profileProposals = sqliteTable("profile_proposals", {
  id: text("id").primaryKey(),
  key: text("key").notNull(),
  proposedValue: text("proposed_value"),
  currentValue: text("current_value"),
  reason: text("reason").notNull(),
  status: text("status", { enum: ["pending", "approved", "denied", "expired"] }).notNull(),
  createdAt: ms("created_at").notNull(),
  resolvedAt: ms("resolved_at"),
});

export const activityLog = sqliteTable(
  "activity_log",
  {
    id: text("id").primaryKey(),
    /** Local day `YYYY-MM-DD` in the User timezone. */
    day: text("day").notNull(),
    kind: text("kind", {
      enum: ["message", "run", "tool", "approval", "memory", "routine", "trigger", "heartbeat", "dreaming"],
    }).notNull(),
    summary: text("summary").notNull(),
    /** Muted second line of the Activity Milestone Timeline row. */
    detail: text("detail").default("").notNull(),
    archived: integer("archived", { mode: "boolean" }).default(false).notNull(),
    createdAt: ms("created_at").notNull(),
  },
  (t) => [index("activity_day_idx").on(t.day)],
);

export const longTermMemory = sqliteTable("long_term_memory", {
  id: text("id").primaryKey(),
  content: text("content").notNull(),
  source: text("source", { enum: ["remember", "dreaming", "user"] }).notNull(),
  shared: integer("shared", { mode: "boolean" }).default(false).notNull(),
  /** Vectorize vector id (null until embedded). */
  vectorId: text("vector_id"),
  createdAt: ms("created_at").notNull(),
  updatedAt: ms("updated_at").notNull(),
});

export const memoryChangelog = sqliteTable("memory_changelog", {
  id: text("id").primaryKey(),
  layer: text("layer", { enum: ["long-term", "profile"] }).notNull(),
  op: text("op", { enum: ["add", "update", "delete"] }).notNull(),
  targetId: text("target_id").notNull(),
  before: text("before"),
  after: text("after"),
  reason: text("reason").notNull(),
  source: text("source", { enum: ["remember", "dreaming", "user"] }).notNull(),
  createdAt: ms("created_at").notNull(),
  undoneAt: ms("undone_at"),
  /** Dreaming Run that made the change. */
  runId: text("run_id"),
});

/**
 * Local vector index for Long-term Memory (development, tests, and the fallback when the
 * `VECTORIZE` binding is absent). Production also writes to Vectorize.
 */
export const memoryVectors = sqliteTable("memory_vectors", {
  id: text("id").primaryKey(),
  /** JSON `number[]` (unit length). */
  vector: text("vector", { mode: "json" }).notNull(),
  updatedAt: ms("updated_at").notNull(),
});

export const routines = sqliteTable("routines", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  prompt: text("prompt").notNull(),
  schedule: text("schedule").notNull(),
  timezone: text("timezone").notNull(),
  catchUp: text("catch_up", { enum: ["run-once", "skip"] })
    .default("run-once")
    .notNull(),
  execution: text("execution", { enum: ["cloud", "desktop", "computer"] })
    .default("cloud")
    .notNull(),
  /** Scheduled Coding Agent (M3): `claude-code`, `codex`, `agy`, or null. */
  codingAgent: text("coding_agent", { enum: ["claude-code", "codex", "agy", "opencode"] }),
  status: text("status", { enum: ["active", "paused"] })
    .default("active")
    .notNull(),
  /** JSON `WatchBeforeWake | null`. */
  watch: text("watch", { mode: "json" }),
  /** M6: Channel id that receives each Run result as a new Thread (also kept on Desk). */
  targetChannelId: text("target_channel_id"),
  /** `agents` schedule id of the pending `fireRoutine` alarm. */
  scheduleId: text("schedule_id"),
  nextRunAt: ms("next_run_at"),
  lastRunAt: ms("last_run_at"),
  createdAt: ms("created_at").notNull(),
});

export const triggers = sqliteTable("triggers", {
  id: text("id").primaryKey(),
  source: text("source", { enum: ["composio", "email", "channel"] }).notNull(),
  app: text("app").notNull(),
  event: text("event").notNull(),
  prompt: text("prompt").notNull(),
  status: text("status", { enum: ["active", "paused"] })
    .default("active")
    .notNull(),
  debounceMs: integer("debounce_ms").default(60000).notNull(),
  lastFiredAt: ms("last_fired_at"),
  title: text("title").default("").notNull(),
  /** ID of its App Account in `UserHub`. Null: nobody knows it, so no event wakes the Trigger. */
  accountId: text("account_id"),
  createdAt: ms("created_at").notNull(),
});

export const runs = sqliteTable(
  "runs",
  {
    id: text("id").primaryKey(),
    origin: text("origin", {
      enum: ["user", "routine", "trigger", "heartbeat", "dreaming", "delegation", "group", "channel", "email"],
    }).notNull(),
    routineId: text("routine_id"),
    triggerId: text("trigger_id"),
    status: text("status", {
      enum: ["queued", "running", "waiting", "done", "failed", "stopped", "missed"],
    }).notNull(),
    execution: text("execution", { enum: ["cloud", "desktop", "computer"] })
      .default("cloud")
      .notNull(),
    /** Local day `YYYY-MM-DD` for daily Run budgets. */
    localDay: text("local_day").notNull(),
    failedSteps: integer("failed_steps").default(0).notNull(),
    startedAt: ms("started_at").notNull(),
    endedAt: ms("ended_at"),
  },
  (t) => [index("runs_local_day_idx").on(t.localDay)],
);

export const missedRuns = sqliteTable("missed_runs", {
  id: text("id").primaryKey(),
  routineId: text("routine_id").notNull(),
  scheduledFor: ms("scheduled_for").notNull(),
  reason: text("reason", {
    enum: ["no-executor", "desktop-offline", "computer-unavailable", "run-limit", "vendor-blocked"],
  }).notNull(),
  resolution: text("resolution", { enum: ["pending", "caught-up", "skipped"] })
    .default("pending")
    .notNull(),
  createdAt: ms("created_at").notNull(),
});

/** Server source of truth for Approvals (`ApprovalStore`). */
export const approvals = sqliteTable(
  "approvals",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id"),
    runId: text("run_id"),
    /** TanStack AI interrupt id, when the Approval came from a `chat()` interrupt. */
    interruptId: text("interrupt_id"),
    toolName: text("tool_name").notNull(),
    actionClass: text("action_class", {
      enum: ["read", "write", "send", "execute", "spend", "destructive"],
    }).notNull(),
    summary: text("summary").notNull(),
    /** Redacted canonical JSON of the input. */
    input: text("input").notNull(),
    inputHash: text("input_hash").notNull(),
    kind: text("kind", { enum: ["server-tool-approval", "generic", "tool-approval"] }).notNull(),
    status: text("status", { enum: ["pending", "approved", "denied", "expired"] }).notNull(),
    createdAt: ms("created_at").notNull(),
    expiresAt: ms("expires_at").notNull(),
    resolvedAt: ms("resolved_at"),
    /** Set when the approved call ran, so one Approval authorizes exactly one call. */
    consumedAt: ms("consumed_at"),
    /** Tool call the Approval gates (TanStack AI `toolCallId`). */
    toolCallId: text("tool_call_id"),
    /** Created during a background Run (Desk `Needs you`) instead of a live chat turn. */
    background: integer("background", { mode: "boolean" }).default(false).notNull(),
    /** Set when a continuation turn started for this Approval (one continuation only). */
    continuedAt: ms("continued_at"),
    /** `denied`: why, without a `Deny` of the User. `approved`: why the action did not run. */
    closedBy: text("closed_by", { enum: ["message", "stop", "ended", "late"] }),
    /** The last status that Desk got. `none`: not on Desk yet. Null: from before this column. */
    deskStatus: text("desk_status", { enum: ["none", "pending", "approved", "denied", "expired"] }),
  },
  (t) => [index("approvals_status_idx").on(t.status), uniqueIndex("approvals_interrupt_uq").on(t.interruptId)],
);

export const tasks = sqliteTable(
  "tasks",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    notes: text("notes").default("").notNull(),
    status: text("status", { enum: ["todo", "in_progress", "blocked", "done"] }).notNull(),
    /** JSON `TaskOrigin`. */
    origin: text("origin", { mode: "json" }).notNull(),
    /** JSON `string[]`. */
    dependsOn: text("depends_on", { mode: "json" }).notNull(),
    labels: text("labels", { mode: "json" }).notNull(),
    /** JSON `Lease | null` (Phase 2). */
    lease: text("lease", { mode: "json" }),
    link: text("link"),
    /** M7: JSON `TaskThreadLink | null`, the Channel Thread where the Task is discussed. */
    thread: text("thread", { mode: "json" }),
    detail: text("detail").default("").notNull(),
    createdAt: ms("created_at").notNull(),
    updatedAt: ms("updated_at").notNull(),
  },
  (t) => [index("tasks_status_idx").on(t.status)],
);

/** Daily BYOK Model usage per vendor (Usage `Bots` section). Tokens only, never money. */
export const usageDaily = sqliteTable(
  "usage_daily",
  {
    day: text("day").notNull(),
    vendor: text("vendor").notNull(),
    inputTokens: integer("input_tokens").default(0).notNull(),
    outputTokens: integer("output_tokens").default(0).notNull(),
    runs: integer("runs").default(0).notNull(),
  },
  (t) => [uniqueIndex("usage_day_vendor_uq").on(t.day, t.vendor)],
);

/** `mark_reported` items, so Bots never repeat reported findings. */
export const reportedItems = sqliteTable("reported_items", {
  key: text("key").primaryKey(),
  reportedAt: ms("reported_at").notNull(),
});

/**
 * One work turn = one Worked Trace row (chat.md). Survives hibernation: a socket that
 * reconnects reads the active turn from here. A turn left `working` by an evicted DO is
 * marked `failed` on the next start.
 */
export const turns = sqliteTable(
  "turns",
  {
    runId: text("run_id").primaryKey(),
    threadId: text("thread_id").notNull(),
    origin: text("origin", {
      enum: ["user", "routine", "trigger", "heartbeat", "dreaming", "delegation", "group", "channel", "email"],
    }).notNull(),
    status: text("status", { enum: ["working", "waiting", "done", "stopped", "failed"] }).notNull(),
    step: text("step"),
    failedSteps: integer("failed_steps").default(0).notNull(),
    assistantMessageId: text("assistant_message_id"),
    parentRunId: text("parent_run_id"),
    /** Skill versions that supplied instructions or scripts before an Approval. */
    skillPins: text("skill_pins", { mode: "json" }),
    /** On the first turn of a chain: the Task this Run works on. The Task can be in another Bot. */
    taskId: text("task_id"),
    /** Connection id of the Surface that started the turn (gets raw AG-UI chunks). */
    originConnectionId: text("origin_connection_id"),
    startedAt: ms("started_at").notNull(),
    endedAt: ms("ended_at"),
    /** M5 Handoff: JSON `TurnState["actor"]` when another Bot does this work (Worked Trace `actor`). */
    actor: text("actor", { mode: "json" }),
    /** JSON `TurnProblem`: why the Turn failed, for example a Model key that the User must update. */
    problem: text("problem", { mode: "json" }),
  },
  (t) => [index("turns_thread_idx").on(t.threadId, t.startedAt), index("turns_status_idx").on(t.status)],
);

/** Stream chunks of the active turn, for replay to a socket that reconnects. Cleared when the turn ends. */
export const turnChunks = sqliteTable(
  "turn_chunks",
  {
    runId: text("run_id").notNull(),
    seq: integer("seq").notNull(),
    chunk: text("chunk").notNull(),
  },
  (t) => [uniqueIndex("turn_chunks_run_seq_uq").on(t.runId, t.seq)],
);

/** Worked Trace steps. Input and output are redacted and size-capped before storage. */
export const workSteps = sqliteTable(
  "work_steps",
  {
    id: text("id").primaryKey(),
    runId: text("run_id").notNull(),
    seq: integer("seq").notNull(),
    kind: text("kind", { enum: ["model", "tool", "approval", "secret-request", "failover", "notice"] }).notNull(),
    label: text("label").notNull(),
    status: text("status", { enum: ["running", "pending", "done", "error", "denied", "stopped"] }).notNull(),
    toolCallId: text("tool_call_id"),
    toolName: text("tool_name"),
    actionClass: text("action_class"),
    input: text("input"),
    output: text("output"),
    errorCode: text("error_code"),
    approvalId: text("approval_id"),
    startedAt: ms("started_at").notNull(),
    endedAt: ms("ended_at"),
  },
  (t) => [index("work_steps_run_idx").on(t.runId, t.seq)],
);

/** Action Class of App (Composio) tools seen in `find_app_tools`, so `use_app_tool` gates on server data. */
export const appToolClasses = sqliteTable("app_tool_classes", {
  slug: text("slug").primaryKey(),
  toolkit: text("toolkit").notNull(),
  actionClass: text("action_class", {
    enum: ["read", "write", "send", "execute", "spend", "destructive"],
  }).notNull(),
  updatedAt: ms("updated_at").notNull(),
});

/**
 * Coding Agent, terminal, and Skill script Runs on a Desktop or Computer (M3, ADR 0010). Every
 * Run records the Coding Agent, the auth source, the executor, and the git worktree and branch.
 * Never a login token, never a Secret value.
 */
export const codingRuns = sqliteTable(
  "coding_runs",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: ["coding-agent", "terminal", "skill-script"] }).notNull(),
    agent: text("agent", { enum: ["claude-code", "codex", "agy", "opencode"] }),
    executor: text("executor", { enum: ["desktop", "computer"] }).notNull(),
    desktopId: text("desktop_id"),
    computerId: text("computer_id"),
    /** Name of the Desktop or Computer at the start: it stays after a rename or a removal. */
    computerName: text("computer_name"),
    /** Full path of the Run folder, or `@bot` for the private folder of the Bot. */
    folder: text("folder"),
    authSource: text("auth_source", { enum: ["api_key", "local_login", "instabox_secret", "agent_vault"] }),
    mode: text("mode", { enum: ["interactive", "scheduled"] }).notNull(),
    turnRunId: text("turn_run_id"),
    threadId: text("thread_id"),
    routineId: text("routine_id"),
    toolCallId: text("tool_call_id"),
    title: text("title").notNull(),
    projectDir: text("project_dir"),
    worktree: text("worktree"),
    branch: text("branch"),
    commitSha: text("commit_sha"),
    pullRequestUrl: text("pull_request_url"),
    summary: text("summary"),
    status: text("status", {
      enum: ["starting", "running", "waiting", "succeeded", "failed", "cancelled", "timed_out"],
    }).notNull(),
    exitCode: integer("exit_code"),
    errorCode: text("error_code"),
    budgetSeconds: integer("budget_seconds").notNull(),
    /** Older Runs have no verified redaction of the title, summary and output. */
    outputRedacted: integer("output_redacted", { mode: "boolean" }).default(false).notNull(),
    /** Missing Desktop events after the latest output row. */
    pendingGaps: text("pending_gaps", { mode: "json" }).$type<{ from: number; to: number }[]>(),
    removedRows: integer("removed_rows").default(0).notNull(),
    /** Last output seq stored (dedupe of daemon events). */
    lastSeq: integer("last_seq").default(0).notNull(),
    startedAt: ms("started_at").notNull(),
    endedAt: ms("ended_at"),
  },
  (t) => [index("coding_runs_started_idx").on(t.startedAt), index("coding_runs_status_idx").on(t.status)],
);

/** Redacted, size-capped output chunks of Coding Runs (Run card live output and replay). */
export const codingRunOutput = sqliteTable(
  "coding_run_output",
  {
    runId: text("run_id").notNull(),
    seq: integer("seq").notNull(),
    type: text("type", { enum: ["text", "tool_call", "tool_result", "diff", "status", "stderr"] }).notNull(),
    text: text("text"),
    tool: text("tool"),
    gapsBefore: text("gaps_before", { mode: "json" }).$type<{ from: number; to: number }[]>(),
    at: ms("at").notNull(),
  },
  (t) => [uniqueIndex("coding_run_output_run_seq_uq").on(t.runId, t.seq)],
);

/** Open Coding Agent permission prompts (`session.permission`) mapped to Approvals. */
export const codingPermissions = sqliteTable("coding_permissions", {
  approvalId: text("approval_id").primaryKey(),
  runId: text("run_id").notNull(),
  requestId: text("request_id").notNull(),
  answeredAt: ms("answered_at"),
});

// ---------------------------------------------------------------------------------------------
// Phase 2 (M5, M6): delegation and Surface Runs
// ---------------------------------------------------------------------------------------------

/**
 * Delegations. `direction = out`: this Bot handed work to `peerBotId` (Handoff trace in
 * `threadId`). `direction = in`: `peerBotId` handed work to this Bot (`threadId` is the work thread).
 */
export const delegations = sqliteTable(
  "delegations",
  {
    id: text("id").primaryKey(),
    direction: text("direction", { enum: ["out", "in"] }).notNull(),
    kind: text("kind", { enum: ["task", "message"] }).notNull(),
    peerBotId: text("peer_bot_id").notNull(),
    peerName: text("peer_name").notNull(),
    task: text("task").notNull(),
    hop: integer("hop").notNull(),
    /** JSON string[]: Bot ids that delegated in this chain, first first. */
    chain: text("chain", { mode: "json" }).notNull(),
    status: text("status", {
      enum: ["working", "waiting", "done", "failed", "stopped", "paused", "refused"],
    }).notNull(),
    refusal: text("refusal"),
    threadId: text("thread_id").notNull(),
    /** Out: run id of the Handoff trace turn. In: root run id of the work Run. */
    traceRunId: text("trace_run_id").notNull(),
    remoteRunId: text("remote_run_id"),
    /** Out: the turn of this Bot that delegated (loop guard: delegations per turn). */
    sourceRunId: text("source_run_id"),
    createdAt: ms("created_at").notNull(),
    endedAt: ms("ended_at"),
  },
  (t) => [index("delegations_source_idx").on(t.sourceRunId), index("delegations_trace_idx").on(t.traceRunId)],
);

/** Approvals raised by a delegated Bot, mirrored into the delegating Bot's thread (resolve forwards). */
export const delegatedApprovals = sqliteTable("delegated_approvals", {
  approvalId: text("approval_id").primaryKey(),
  delegationId: text("delegation_id").notNull(),
  peerBotId: text("peer_bot_id").notNull(),
  createdAt: ms("created_at").notNull(),
});

/**
 * Background Runs that answer a Surface other than this Bot's own chat: delegated work, a Group
 * reply, or a Channel reply. Keyed by the root run id, so Approval continuations find it.
 */
export const surfaceRuns = sqliteTable("surface_runs", {
  rootRunId: text("root_run_id").primaryKey(),
  kind: text("kind", { enum: ["delegation", "group", "channel", "email", "messaging"] }).notNull(),
  /** Delegation id, Group id, or Channel id. */
  targetId: text("target_id").notNull(),
  /** JSON: Channel `threadId`, delegation chain, and so on. */
  meta: text("meta", { mode: "json" }).notNull(),
  createdAt: ms("created_at").notNull(),
});
