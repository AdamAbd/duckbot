import { MAX_UNREAD, type SurfaceCard } from "@duckbot/domain";
import type { HarnessEnv } from "../env";
import { formatReplyPreview } from "../bot/bot-helpers";
import { redactLikelySecrets } from "../memory/memory-store";
import { errorFields, logEvent } from "../observability/log";

/**
 * Sidebar summary of one conversation: last message, unread count, and read position.
 *
 * The Durable Object that owns the messages also owns the read position (its KV storage). After each
 * change it writes a copy to its own D1 row, and `GET /api/conversations` reads only D1. So the list
 * wakes no Durable Object. The text is User content: it never enters a log, an event, or an error.
 */

/** Read position: time of the newest message that the User read. 0: nothing read. */
const READ_KEY = "conversation-read-at";
/** What the last successful D1 write contained, to skip a write that changes nothing. */
const SYNCED_KEY = "conversation-synced";
/** Messages for a normal pass. A conversation with more unread messages loads `MAX_UNREAD`. */
const RECENT = 20;
/** Wait before a failed D1 write is tried again. */
export const CONVERSATION_RETRY_SECONDS = 60;

export interface ConversationMessage {
  /** Creation time in ms. */
  at: number;
  from: "user" | "bot" | "system";
  /** One line for the row. Null: the User sees no message (for example only tool calls). */
  text: string | null;
}

export interface OpenApprovalCopy {
  id: string;
  /** Group, Channel, or other Bot that shows the card. Null: the chat of this Bot. */
  shownIn: string | null;
  expiresAt: number;
}

type Redact = (text: string) => string;

export interface ConversationPorts {
  kv: Pick<DurableObjectStorage["kv"], "get" | "put">;
  db: HarnessEnv["DB"];
  table: "bots" | "groups" | "channels";
  userId: string;
  id: string;
  /** The newest messages first. */
  recent(limit: number, redact: Redact): ConversationMessage[];
  /** `BotAgent` only: the open Approvals of its `ApprovalStore`. */
  approvals?(): OpenApprovalCopy[];
  /** `BotAgent` only: loads the Vault values that must not enter D1. */
  redactor?(): Promise<Redact>;
  /** After the D1 write: open Surfaces read the list again. */
  announce(): void;
  /** After a failed D1 write: call `changed()` later. */
  retry(): Promise<unknown>;
  /** False: the conversation is deleted. */
  active(): boolean;
}

/** One line for a message with text, or for its first card. */
export function messageLine(from: ConversationMessage["from"], text: string, cards: SurfaceCard[], redact: Redact) {
  const line = formatReplyPreview(text, (t) => redactLikelySecrets(redact(t))) ?? cardLine(cards[0], redact);
  return line && from === "user" ? `You: ${line}` : line;
}

function cardLine(card: SurfaceCard | undefined, redact: Redact): string | null {
  if (!card) return null;
  if (card.type === "approval") return "Asked for your Approval";
  if (card.type === "round-limit") return "Round limit reached";
  return formatReplyPreview(card.title, (t) => redactLikelySecrets(redact(t)));
}

export class Conversation {
  private dirty = false;
  private running: Promise<void> | null = null;

  constructor(private readonly ports: ConversationPorts) {}

  /**
   * On each start of the Durable Object, before any new message. A conversation from before this
   * version has no read position: all its messages count as read. A new conversation starts at 0.
   */
  start(): void {
    if (!this.ports.active()) return;
    if (this.ports.kv.get<number>(READ_KEY) === undefined) {
      this.ports.kv.put(READ_KEY, this.ports.recent(1, (t) => t)[0]?.at ?? 0);
    }
    void this.changed();
  }

  /** The messages, the read position, or the Approvals changed. Never throws. Resolves after the D1 write. */
  changed(): Promise<void> {
    this.dirty = true;
    this.running ??= this.write();
    return this.running;
  }

  /** The User sees all messages up to `upTo`. The position never moves back or past the newest message. */
  read(upTo: number): Promise<void> {
    if (!this.ports.active()) return Promise.resolve();
    const newest = this.ports.recent(1, (t) => t)[0]?.at ?? 0;
    const before = this.readAt();
    const next = Math.max(before, Math.min(upTo, newest));
    if (next !== before) this.ports.kv.put(READ_KEY, next);
    return this.changed();
  }

  private readAt(): number {
    return this.ports.kv.get<number>(READ_KEY) ?? 0;
  }

  private summary(redact: Redact) {
    const readAt = this.readAt();
    let messages = this.ports.recent(RECENT, redact);
    const complete = messages.length < RECENT || (messages.some((m) => m.text) && messages.at(-1)!.at <= readAt);
    if (!complete) messages = this.ports.recent(MAX_UNREAD, redact);
    const last = messages.find((m) => m.text);
    return {
      text: last?.text ?? null,
      at: last?.at ?? null,
      unread: messages.filter((m) => m.from === "bot" && m.text && m.at > readAt).length,
      readAt,
      approvals: this.ports.approvals?.() ?? [],
    };
  }

  private async write(): Promise<void> {
    // Changes of one moment (a message and its card) become one write.
    await Promise.resolve();
    try {
      while (this.dirty && this.ports.active()) {
        this.dirty = false;
        const key = JSON.stringify(this.summary((t) => t));
        if (this.ports.kv.get<string>(SYNCED_KEY) === key) continue;
        const redact = (await this.ports.redactor?.()) ?? ((t: string) => t);
        if (!this.ports.active()) return;
        // The messages can change while the Vault values load.
        const summary = this.summary(redact);
        const written = JSON.stringify(this.summary((t) => t));
        await this.ports.db.batch(this.statements(summary));
        if (!this.ports.active()) return;
        this.ports.kv.put(SYNCED_KEY, written);
        this.ports.announce();
      }
    } catch (error) {
      logEvent("warn", "conversation.sync_failed", { kind: this.ports.table, ...errorFields(error) });
      if (this.ports.active()) {
        await this.ports
          .retry()
          .catch((e: unknown) => logEvent("warn", "conversation.retry_failed", { ...errorFields(e) }));
      }
    } finally {
      this.running = null;
    }
  }

  private statements(s: ReturnType<Conversation["summary"]>): D1PreparedStatement[] {
    const { db, table, id, userId } = this.ports;
    // `table` is one of three constants. Each statement names the User and touches only existing rows.
    const list = [
      db
        .prepare(
          `UPDATE ${table} SET last_message_text = ?1, last_message_at = ?2, unread_count = ?3, read_at = ?4 WHERE id = ?5 AND user_id = ?6`,
        )
        .bind(s.text, s.at, s.unread, s.readAt, id, userId),
    ];
    if (table !== "bots") return list;
    list.push(db.prepare("DELETE FROM open_approvals WHERE bot_id = ?1 AND user_id = ?2").bind(id, userId));
    for (const a of s.approvals) {
      list.push(
        db
          .prepare(
            "INSERT INTO open_approvals (approval_id, user_id, bot_id, shown_in, expires_at) SELECT ?1, user_id, id, ?2, ?3 FROM bots WHERE id = ?4 AND user_id = ?5",
          )
          .bind(a.id, a.shownIn, a.expiresAt, id, userId),
      );
    }
    return list;
  }
}
