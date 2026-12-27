import { z } from "zod";
import { Id, Timestamp } from "./ids";
import { addDays, toLocal } from "./time";

/** The three conversations of the sidebar. */
export const ConversationKind = z.enum(["bot", "group", "channel"]);
export type ConversationKind = z.infer<typeof ConversationKind>;

/** The server counts no further. A Surface shows `99+`. */
export const MAX_UNREAD = 100;

/** What the sidebar shows about one conversation (`GET /api/conversations`). */
export const ConversationSummary = z.object({
  kind: ConversationKind,
  /** Id of the Bot, Group, or Channel. */
  id: Id,
  /** Newest message on one line. `You: ` marks a message of the User. Null: no message yet. */
  lastMessage: z.object({ text: z.string().max(200), at: Timestamp }).nullable(),
  /** The User read all messages up to this time. Null: nothing read yet. */
  readAt: Timestamp.nullable(),
  /** Messages of Bots after `readAt`, at most {@link MAX_UNREAD}. */
  unread: z.number().int().min(0).max(MAX_UNREAD),
  /** An open Approval of the `ApprovalStore` waits for the User. */
  needsApproval: z.boolean(),
});
export type ConversationSummary = z.infer<typeof ConversationSummary>;

/** `upTo`: time of the newest message that the User sees. The read position never moves back. */
export const MarkReadInput = z.object({ upTo: Timestamp });
export type MarkReadInput = z.infer<typeof MarkReadInput>;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");

/**
 * Short time of a message in the timezone of the User: today `09:41`, the six days before `Mon`,
 * older `8 Dec`, another year `8 Dec 2025`. A time in the future (clock difference) shows the time.
 */
export function messageTime(at: string | Date, now: Date, timeZone: string): string {
  const then = toLocal(new Date(at), timeZone);
  const today = toLocal(now, timeZone);
  const daysAgo = Math.round(
    (Date.UTC(today.year, today.month - 1, today.day) - Date.UTC(then.year, then.month - 1, then.day)) / 86_400_000,
  );
  if (daysAgo <= 0) return `${two(then.hour)}:${two(then.minute)}`;
  if (daysAgo < 7) return WEEKDAYS[addDays(then, 0).weekday]!;
  const day = `${then.day} ${MONTHS[then.month - 1]}`;
  return then.year === today.year ? day : `${day} ${then.year}`;
}
