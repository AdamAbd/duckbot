import { deliverMessage, TemporaryRefusal } from "../messaging";
import {
  botEmailAddress,
  EMAIL_DAILY_LIMIT_CODE,
  normalizeMessageId,
  replyReferences,
  type SendEmailInput,
} from "@duckbot/domain";
import { logEvent } from "../../observability/log";
import type { EmailOwner, EmailThreadRef, InboundEmailPort } from "./inbound";
import { EmailSendError, isRefusal, markDailyLimit, type EmailSender } from "./sender";

/**
 * D1 access for the Email Surface (tables `email_settings`, `email_threads`, `email_messages`,
 * migrations `0004` and `0010`). Every query is scoped by `user_id` resolved from the handle (inbound) or
 * from the Bot's own Durable Object name (outbound), never from Model text.
 */
export class EmailStore {
  constructor(
    private readonly db: D1Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Null also in a stopped account (`Delete account`). */
  async owner(handle: string): Promise<EmailOwner | null> {
    const row = await this.db
      .prepare(
        "SELECT s.user_id AS userId, s.allowed_senders AS allowed, u.email AS email FROM email_settings s JOIN user u ON u.id = s.user_id WHERE s.handle = ?1 AND u.deletion_started_at IS NULL",
      )
      .bind(handle)
      .first<{ userId: string; allowed: string; email: string }>();
    if (!row) return null;
    return { userId: row.userId, accountEmail: row.email.toLowerCase(), allowedSenders: parseList(row.allowed) };
  }

  async handleOf(userId: string): Promise<string | null> {
    const row = await this.db
      .prepare("SELECT handle FROM email_settings WHERE user_id = ?1")
      .bind(userId)
      .first<{ handle: string }>();
    return row?.handle ?? null;
  }

  async bot(userId: string, slugOrId: { slug?: string; id?: string }) {
    const row = await this.db
      .prepare(
        slugOrId.slug
          ? "SELECT id, slug, name FROM bots WHERE user_id = ?1 AND slug = ?2 AND deleting_at IS NULL"
          : "SELECT id, slug, name FROM bots WHERE user_id = ?1 AND id = ?2 AND deleting_at IS NULL",
      )
      .bind(userId, slugOrId.slug ?? slugOrId.id ?? "")
      .first<{ id: string; slug: string; name: string }>();
    return row ?? null;
  }

  async findThread(userId: string, botId: string, messageIds: ReadonlyArray<string>): Promise<EmailThreadRef | null> {
    for (const id of messageIds) {
      const row = await this.db
        .prepare(
          "SELECT t.id AS id, t.thread_id AS threadId, t.subject AS subject FROM email_messages m JOIN email_threads t ON t.id = m.email_thread_id WHERE m.user_id = ?1 AND m.message_id = ?2 AND t.bot_id = ?3",
        )
        .bind(userId, id, botId)
        .first<EmailThreadRef>();
      if (row) return row;
    }
    return null;
  }

  async thread(userId: string, botId: string, id: string) {
    return (
      (await this.db
        .prepare(
          "SELECT id, thread_id AS threadId, subject, counterpart FROM email_threads WHERE user_id = ?1 AND bot_id = ?2 AND id = ?3",
        )
        .bind(userId, botId, id)
        .first<EmailThreadRef & { counterpart: string }>()) ?? null
    );
  }

  /** The email thread that lives in this chat thread (an Email Run's own thread), if any. */
  async threadForChat(userId: string, botId: string, threadId: string) {
    return (
      (await this.db
        .prepare(
          "SELECT id, thread_id AS threadId, subject, counterpart FROM email_threads WHERE user_id = ?1 AND bot_id = ?2 AND thread_id = ?3 ORDER BY created_at DESC LIMIT 1",
        )
        .bind(userId, botId, threadId)
        .first<EmailThreadRef & { counterpart: string }>()) ?? null
    );
  }

  /**
   * The record of this message for this Bot. An inbound record without a Run id is from before migration `0010`:
   * the email was handled, or it failed for good, so it counts for each Bot and never starts work.
   */
  async findMessage(userId: string, botId: string, messageId: string) {
    const row = await this.db
      .prepare(
        "SELECT t.id AS id, t.thread_id AS threadId, t.subject AS subject, m.run_id AS runId FROM email_messages m JOIN email_threads t ON t.id = m.email_thread_id WHERE m.user_id = ?1 AND m.message_id = ?2 AND (t.bot_id = ?3 OR (m.direction = 'in' AND m.run_id IS NULL)) ORDER BY m.run_id IS NULL DESC LIMIT 1",
      )
      .bind(userId, messageId, botId)
      .first<EmailThreadRef & { runId: string | null }>();
    if (!row) return null;
    const { runId, ...thread } = row;
    return { thread, runId };
  }

  async createThread(input: {
    userId: string;
    botId: string;
    subject: string;
    counterpart: string;
    id?: string;
    threadId?: string;
  }): Promise<EmailThreadRef> {
    const id = input.id ?? `eml_${crypto.randomUUID()}`;
    const threadId = input.threadId ?? `email_${crypto.randomUUID()}`;
    const at = this.now().getTime();
    await this.db
      .prepare(
        "INSERT INTO email_threads (id, user_id, bot_id, thread_id, subject, counterpart, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7) ON CONFLICT (id) DO NOTHING",
      )
      .bind(id, input.userId, input.botId, threadId, input.subject, input.counterpart, at)
      .run();
    return { id, threadId, subject: input.subject };
  }

  async recordMessage(input: {
    userId: string;
    emailThreadId: string;
    messageId: string;
    direction: "in" | "out";
    references: string[];
    /** Inbound only. */
    runId?: string;
  }): Promise<void> {
    const at = this.now().getTime();
    await this.db.batch([
      this.db
        .prepare(
          'INSERT OR IGNORE INTO email_messages (user_id, message_id, email_thread_id, direction, "references", run_id, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)',
        )
        .bind(
          input.userId,
          input.messageId,
          input.emailThreadId,
          input.direction,
          JSON.stringify(input.references),
          input.runId ?? null,
          at,
        ),
      this.db.prepare("UPDATE email_threads SET updated_at = ?1 WHERE id = ?2").bind(at, input.emailThreadId),
    ]);
  }

  /** Newest message of a thread (the parent of a reply) with its ancestor chain. */
  async lastMessage(emailThreadId: string): Promise<{ messageId: string; references: string[] } | null> {
    const row = await this.db
      .prepare(
        'SELECT message_id AS messageId, "references" AS refs FROM email_messages WHERE email_thread_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT 1',
      )
      .bind(emailThreadId)
      .first<{ messageId: string; refs: string }>();
    return row ? { messageId: row.messageId, references: parseList(row.refs) } : null;
  }

  /** The inbound port for `processInboundEmail`. */
  inboundPort(opts: {
    domain: string;
    requireAuth: boolean;
    startRun: InboundEmailPort["startRun"];
  }): InboundEmailPort {
    return {
      domain: opts.domain,
      requireAuth: opts.requireAuth,
      findOwner: (handle) => this.owner(handle),
      findBot: (userId, slug) => this.bot(userId, { slug }),
      findThread: (userId, botId, ids) => this.findThread(userId, botId, ids),
      findMessage: (userId, botId, id) => this.findMessage(userId, botId, id),
      createThread: (input) => this.createThread(input),
      recordMessage: (input) => this.recordMessage(input),
      startRun: opts.startRun,
      now: this.now,
    };
  }
}

function parseList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string");
  if (typeof value !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export type SendBotEmailResult =
  | { status: "sent"; to: string; subject: string; emailThreadId: string }
  | { status: "uncertain"; message: string }
  | { status: "not-sent"; reason: "not-configured" | "daily-limit" | "refused" | "unknown-thread"; message: string };

/**
 * Send one approved email as a Bot. The Policy Gate already asked the User (Action Class `send`)
 * for exactly this input. Replies set `In-Reply-To` / `References`; a new email opens an email
 * thread on the current Bot thread, so the answer comes back into the same conversation.
 */
export async function sendBotEmail(
  deps: {
    store: Pick<EmailStore, "handleOf" | "bot" | "thread" | "lastMessage" | "createThread" | "recordMessage"> &
      Partial<Pick<EmailStore, "threadForChat">>;
    kv: KVNamespace;
    domain: string;
    sender: () => Promise<EmailSender>;
    connected?: boolean;
    approvedFrom?: string;
    idempotency?: string;
    sent?: (started: number) => void;
    signal?: AbortSignal;
    wait?: (ms: number) => Promise<void>;
    now?: () => Date;
  },
  ids: { userId: string; botId: string; threadId: string },
  input: SendEmailInput,
): Promise<SendBotEmailResult> {
  const now = deps.now ?? (() => new Date());
  const handle = deps.domain ? await deps.store.handleOf(ids.userId) : null;
  const bot = await deps.store.bot(ids.userId, { id: ids.botId });
  if (!deps.domain || !handle || !bot) {
    return { status: "not-sent", reason: "not-configured", message: "Email is not set up for this Bot." };
  }
  const from = deps.connected ? bot.slug + "@" + deps.domain : botEmailAddress(bot.slug, handle, deps.domain);
  if (deps.approvedFrom !== undefined && from !== deps.approvedFrom)
    return { status: "not-sent", reason: "not-configured", message: "The sender changed. Check Email in Settings." };
  let thread: { id: string; subject: string } | null = null;
  const headers: Record<string, string> = {};
  let references: string[] = [];
  if (input.emailThreadId) {
    thread = await deps.store.thread(ids.userId, ids.botId, input.emailThreadId);
    if (!thread) return { status: "not-sent", reason: "unknown-thread", message: "That email thread does not exist." };
  } else {
    // Inside an Email Run's thread, an email back to the same person is a reply on that thread.
    const own = (await deps.store.threadForChat?.(ids.userId, ids.botId, ids.threadId)) ?? null;
    if (own && own.counterpart.toLowerCase() === input.to.trim().toLowerCase()) thread = own;
  }
  if (thread) {
    const parent = await deps.store.lastMessage(thread.id);
    if (parent) {
      headers["In-Reply-To"] = `<${parent.messageId}>`;
      headers["References"] = replyReferences(parent.references, parent.messageId);
      references = [...parent.references.filter((r) => r !== parent.messageId), parent.messageId];
    }
  }
  const to = input.to.trim().toLowerCase();
  let messageId: string;
  let requested = false;
  try {
    const sender = await deps.sender();
    requested = true;
    const start = now().getTime();
    const sent = await deliverMessage(
      () =>
        sender.send(
          {
            from: { email: from, name: bot.name },
            to,
            subject: input.subject,
            text: input.body,
            headers,
          },
          deps.idempotency,
        ),
      deps.signal,
      deps.wait,
    );
    deps.sent?.(start);
    messageId = normalizeMessageId(sent.messageId) ?? `local-${crypto.randomUUID()}@${deps.domain}`;
  } catch (error) {
    const temporary = error instanceof TemporaryRefusal;
    const code = error instanceof EmailSendError ? error.code : temporary ? "E_RATE_LIMIT_EXCEEDED" : "E_UNKNOWN";
    logEvent("warn", "email.send_failed", { botId: ids.botId, code });
    if (code === EMAIL_DAILY_LIMIT_CODE) {
      if (!deps.connected) await markDailyLimit(deps.kv, now());
      return {
        status: "not-sent",
        reason: "daily-limit",
        message: "Daily email limit reached. The email was not sent. Try again tomorrow.",
      };
    }
    if (deps.connected && isRefusal(code))
      return {
        status: "not-sent",
        reason: "refused",
        message: "Check your Resend connection in Settings. The email was not sent.",
      };
    if (requested && !temporary && !isRefusal(code)) {
      return { status: "uncertain", message: "Check the email service before you send this email again." };
    }
    return { status: "not-sent", reason: "refused", message: "The email service refused the email. It was not sent." };
  }
  const target =
    thread ??
    (await deps.store.createThread({
      userId: ids.userId,
      botId: ids.botId,
      subject: input.subject,
      counterpart: to,
      threadId: ids.threadId,
    }));
  await deps.store.recordMessage({
    userId: ids.userId,
    emailThreadId: target.id,
    messageId,
    direction: "out",
    references,
  });
  logEvent("info", "email.sent", { botId: ids.botId, emailThreadId: target.id });
  return { status: "sent", to, subject: input.subject, emailThreadId: target.id };
}
