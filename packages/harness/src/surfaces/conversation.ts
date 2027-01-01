import {
  MAX_UNREAD,
  PICTURES_LINE,
  type ConversationSummary,
  type PictureView,
  type SurfaceCard,
} from "@duckbot/domain";
import type { HarnessEnv } from "../env";
import { formatReplyPreview } from "../bot/bot-helpers";
import { redactLikelySecrets } from "../memory/memory-store";
import { errorFields, logEvent } from "../observability/log";

/**
 * Sidebar summary of one conversation: last message, unread count, and read position.
 *
 * The Durable Object that owns the messages also owns the read position (its KV storage). After each
 * change it writes a copy to its own D1 row, and `GET /api/conversations` reads only D1. So the list
 * wakes no Durable Object. The text is User content: it only enters a chat event after redaction.
 */

/** Read position: time of the newest message that the User read. 0: nothing read. */
const READ_KEY = "conversation-read-at";
/** What the last successful D1 write contained, to skip a write that changes nothing. */
const SYNCED_KEY = "conversation-synced";
/** Messages for a normal pass. A conversation with more unread messages loads `MAX_UNREAD`. */
const RECENT = 20;
/** Wait before a failed write is tried again. */
export const CONVERSATION_RETRY_SECONDS = 60;

export interface ConversationMessage {
  /** Creation time in ms. */
  at: number;
  from: "user" | "bot" | "system";
  text: string;
  /** For a message without visible text: its card or its files. */
  other: string | null;
}

export interface OpenApprovalCopy {
  id: string;
  /** Group, Channel, or other Bot that shows the card. Null: the chat of this Bot. */
  shownIn: string | null;
  expiresAt: number;
}

/** The part of the event that saves a read of the list. It has no User content. */
export interface ReadPosition {
  readAt: string | null;
  unread: number;
}

export interface ConversationPorts {
  kv: Pick<DurableObjectStorage["kv"], "get" | "put">;
  db: HarnessEnv["DB"];
  table: "bots" | "groups" | "channels";
  userId: string;
  id: string;
  /** The newest messages first. A message that the Bot read late can have an earlier time. */
  recent(limit: number): ConversationMessage[];
  /** `BotAgent` only: the open Approvals of its `ApprovalStore`. */
  approvals?(): OpenApprovalCopy[];
  /** Removes the Vault values of the User (`UserHub`). When it fails, nothing is written. */
  redact(text: string): Promise<string>;
  /** After the D1 write: open Surfaces read the list again. With `read`, only the read position changed. */
  announce(read?: ReadPosition, summary?: ConversationSummary): void;
  /** After a failed write: call `synchronize()` after `CONVERSATION_RETRY_SECONDS`. */
  retry(): Promise<unknown>;
  /** False: the conversation is deleted. */
  active(): boolean;
}

export const APPROVAL_LINE = "Asked for your Approval";
export const SECRET_LINE = "Asked for a Secret";

/** What a card says in the list. */
export function cardLine(card: SurfaceCard | undefined, pictures: readonly PictureView[] = []): string | null {
  if (!card) return pictures.some((p) => p.state === "ready") ? PICTURES_LINE : null;
  if (card.type === "approval") return APPROVAL_LINE;
  if (card.type === "secret-request") return SECRET_LINE;
  return card.type === "round-limit" ? "Round limit reached" : card.title;
}

/** The part of a message that the list shows. Null: the User sees no message (for example only tool calls). */
function shownText(m: ConversationMessage): string | null {
  if (formatReplyPreview(m.text)) return m.text;
  return m.other && formatReplyPreview(m.other) ? m.other : null;
}

/** A saved summary without its read position. */
const withoutRead = (key: string) => JSON.stringify({ ...JSON.parse(key), readAt: 0, unread: 0 });

const newestTime = (messages: ConversationMessage[]) => Math.max(0, ...messages.map((m) => m.at));

export class Conversation {
  private dirty = false;
  private running: Promise<void> | null = null;
  private retryWaits = false;

  constructor(private readonly ports: ConversationPorts) {}

  /**
   * On each start of the Durable Object, before any new message. A conversation from before this
   * version has no read position: all its messages count as read. A new conversation starts at 0.
   */
  start(): void {
    if (!this.ports.active()) return;
    if (this.ports.kv.get<number>(READ_KEY) === undefined) {
      this.ports.kv.put(READ_KEY, newestTime(this.ports.recent(RECENT)));
    }
    void this.changed();
  }

  /** The messages, the read position, or the Approvals changed. Never throws. Resolves after the D1 write. */
  changed(): Promise<void> {
    this.dirty = true;
    this.running ??= this.write();
    return this.running;
  }

  /** The alarm of `retry()`, and the first copy of a conversation from an earlier version. */
  synchronize(): Promise<void> {
    this.retryWaits = false;
    return this.ports.active() ? this.changed() : Promise.resolve();
  }

  /** The User sees all messages up to `upTo`. The position never moves back or past the newest message. */
  read(upTo: number): Promise<void> {
    if (!this.ports.active()) return Promise.resolve();
    const newest = newestTime(this.ports.recent(RECENT));
    const before = this.readAt();
    const next = Math.max(before, Math.min(upTo, newest));
    if (next !== before) this.ports.kv.put(READ_KEY, next);
    return this.changed();
  }

  private readAt(): number {
    return this.ports.kv.get<number>(READ_KEY) ?? 0;
  }

  private summary() {
    const readAt = this.readAt();
    let messages = this.ports.recent(RECENT);
    const complete =
      messages.length < RECENT || (messages.some((m) => m.at <= readAt) && messages.some((m) => shownText(m)));
    if (!complete) messages = this.ports.recent(MAX_UNREAD);
    const shown = messages.filter((m) => shownText(m));
    const last = shown.reduce<ConversationMessage | undefined>(
      (max, m) => (max && max.at >= m.at ? max : m),
      undefined,
    );
    return {
      text: last ? shownText(last) : null,
      from: last?.from ?? null,
      at: last?.at ?? null,
      unread: shown.filter((m) => m.from === "bot" && m.at > readAt).length,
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
        const summary = this.summary();
        const key = JSON.stringify({ ...summary, text: summary.text && formatReplyPreview(summary.text) });
        const synced = this.ports.kv.get<string>(SYNCED_KEY);
        if (synced === key) continue;
        const clean = summary.text && formatReplyPreview(await this.ports.redact(summary.text), redactLikelySecrets);
        if (!this.ports.active()) return;
        const line = clean && summary.from === "user" ? `You: ${clean}` : clean || null;
        await this.ports.db.batch(this.statements(line, summary));
        if (!this.ports.active()) return;
        this.ports.kv.put(SYNCED_KEY, key);
        const { readAt, unread } = summary;
        const read = { readAt: readAt ? new Date(readAt).toISOString() : null, unread };
        if (synced && withoutRead(synced) === withoutRead(key)) this.ports.announce(read);
        else
          this.ports.announce(undefined, {
            kind: this.ports.table === "bots" ? "bot" : this.ports.table === "groups" ? "group" : "channel",
            id: this.ports.id,
            ...read,
            lastMessage: line && summary.at ? { text: line, at: new Date(summary.at).toISOString() } : null,
            needsApproval: summary.approvals.some((a) => a.expiresAt > Date.now()),
          });
      }
    } catch (error) {
      logEvent("warn", "conversation.sync_failed", { kind: this.ports.table, ...errorFields(error) });
      // One alarm is enough: it writes the newest state.
      if (this.ports.active() && !this.retryWaits) {
        this.retryWaits = true;
        await this.ports
          .retry()
          .catch((e: unknown) => logEvent("warn", "conversation.retry_failed", { ...errorFields(e) }));
      }
    } finally {
      this.running = null;
    }
  }

  private statements(line: string | null, s: ReturnType<Conversation["summary"]>): D1PreparedStatement[] {
    const { db, table, id, userId } = this.ports;
    // `table` is one of three constants. Each statement names the User and touches only existing rows.
    const list = [
      db
        .prepare(
          `UPDATE ${table} SET last_message_text = ?1, last_message_at = ?2, unread_count = ?3, read_at = ?4 WHERE id = ?5 AND user_id = ?6`,
        )
        .bind(line, s.at, s.unread, s.readAt, id, userId),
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
