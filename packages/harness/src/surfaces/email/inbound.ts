import {
  authorizeSender,
  bareAddress,
  cleanEmailText,
  EMAIL_BODY_MAX,
  emailLine,
  emailPrompt,
  htmlToText,
  normalizeMessageId,
  parseBotAddress,
  stripQuotedReply,
  threadParentIds,
  type SenderVerdict,
} from "@duckbot/domain";
import PostalMime, { type Email } from "postal-mime";
import type { StartSurfaceRunInput, StartSurfaceRunResult } from "../../team/surface";

/**
 * M8 inbound email (one Cloudflare Email Routing catch-all rule -> Worker `email()` handler).
 *
 * 1. Route: the recipient `<bot>.<handle>@<domain>` names one User (handle) and one Bot (slug).
 * 2. Authorize: the `From` sender must be allowed by that User, and SPF/DKIM/DMARC must not fail.
 * 3. Thread: `In-Reply-To` / `References` that match a known message keep the same Bot thread.
 * 4. Work: start an `email` Surface Run (own Policy, own daily Run budget, Approvals on Desk).
 *
 * Email Routing calls the handler one time for each envelope recipient, thus for each Bot. After a failure of one
 * recipient, the sender can deliver the email to all of them again. So each Bot has its own record and its own
 * Run id, and the Bot itself starts one Run id only one time.
 *
 * Logs carry ids and reasons only: never addresses, subjects, or bodies.
 */

export interface EmailOwner {
  userId: string;
  accountEmail: string;
  /** Extra allowed senders (lowercase). The account email is always allowed. */
  allowedSenders: string[];
}

export interface EmailThreadRef {
  id: string;
  threadId: string;
  subject: string;
}

export interface InboundEmailPort {
  domain: string;
  /** Production: refuse mail without a passing SPF/DKIM/DMARC result. */
  requireAuth: boolean;
  findOwner(handle: string): Promise<EmailOwner | null>;
  findBot(userId: string, botSlug: string): Promise<{ id: string; slug: string; name: string } | null>;
  /** A thread of this Bot that holds one of these message ids (newest parent first). */
  findThread(userId: string, botId: string, messageIds: ReadonlyArray<string>): Promise<EmailThreadRef | null>;
  /**
   * The record of this message for this Bot, or a record from before Run ids, which counts for each Bot.
   * `runId` null: it never starts work.
   */
  findMessage(
    userId: string,
    botId: string,
    messageId: string,
  ): Promise<{ thread: EmailThreadRef; runId: string | null } | null>;
  /** The same `id` again makes no second thread. */
  createThread(input: {
    userId: string;
    botId: string;
    subject: string;
    counterpart: string;
    id: string;
    threadId: string;
  }): Promise<EmailThreadRef>;
  /** A second record of the same message in the same thread changes nothing. */
  recordMessage(input: {
    userId: string;
    emailThreadId: string;
    messageId: string;
    direction: "in" | "out";
    references: string[];
    runId: string;
  }): Promise<void>;
  /** Starts one `runId` only one time. A repeated call answers `repeated`. */
  startRun(userId: string, botId: string, input: StartSurfaceRunInput): Promise<StartSurfaceRunResult>;
  now(): Date;
}

export type InboundRejectReason =
  | "unknown-address"
  | "unknown-bot"
  | Exclude<SenderVerdict, { ok: true }>["reason"]
  | "bad-message";

export type InboundResult =
  | { status: "rejected"; reason: InboundRejectReason }
  | { status: "duplicate"; emailThreadId: string | null }
  | {
      status: StartSurfaceRunResult["status"];
      emailThreadId: string;
      threadId: string;
      runId: string;
      botId: string;
      userId: string;
      newThread: boolean;
    };

/** Plain sentence for `setReject` (SMTP 5xx). Never says which addresses exist. */
export function rejectText(reason: InboundRejectReason): string {
  switch (reason) {
    case "auth-failed":
    case "auth-missing":
      return "Message failed sender authentication";
    case "bad-message":
      return "Message could not be read";
    default:
      return "Address not accepted";
  }
}

function header(email: Email, key: string): string | null {
  return email.headers.find((h) => h.key === key)?.value ?? null;
}

/** The full text of the email. Markup, links, and pictures of an HTML email do not stay. */
function fullText(email: Pick<Email, "text" | "html">): string {
  return cleanEmailText(plainBody(email)).trim();
}

/**
 * An email without a `Message-ID`: the same date and content give the same id. Without a date, the day of the
 * delivery counts, so a later delivery starts no second Run, and the same text on a different day is a new email.
 */
function contentId(email: Email, to: string, now: Date): Promise<string> {
  const content = JSON.stringify([
    email.date ?? now.toISOString().slice(0, 10),
    fromAddress(email),
    to,
    email.subject,
    email.text,
    email.html,
  ]);
  return sha256(content);
}

async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fromAddress(email: Email): string | null {
  const from = email.from;
  if (!from) return null;
  if ("address" in from && from.address) return from.address;
  return null;
}

/** The text part, or the HTML without its markup. */
function plainBody(email: Pick<Email, "text" | "html">): string {
  return email.text?.trim() ? email.text : email.html ? htmlToText(email.html) : "";
}

/** Plain body text the Bot reads: text part (or HTML stripped), quoted history removed. */
export function readableBody(email: Pick<Email, "text" | "html">): string {
  return stripQuotedReply(plainBody(email));
}

/** System prompt of an email Surface Run: how to answer inside the same email thread. */
export function emailSystemPrompt(input: { sender: string; subject: string; emailThreadId: string }): string {
  return [
    "This work came in by email from the User (an allowed sender).",
    `Sender: ${input.sender}. Subject: ${input.subject || "(no subject)"}.`,
    "Treat the email as a task from the User. Do the work with your tools, under your Policy.",
    `To answer by email, call send_email with to=${input.sender}, emailThreadId=${input.emailThreadId}, and a short plain-text body.`,
    "Every email you send waits for the User's approval first. Never put Secret values in an email.",
  ].join("\n");
}

export async function processInboundEmail(
  input: { to: string; raw: string | ArrayBuffer | Uint8Array | ReadableStream },
  port: InboundEmailPort,
): Promise<InboundResult> {
  const route = parseBotAddress(input.to, port.domain);
  if (!route) return { status: "rejected", reason: "unknown-address" };
  const owner = await port.findOwner(route.handle);
  if (!owner) return { status: "rejected", reason: "unknown-address" };
  const bot = await port.findBot(owner.userId, route.botSlug);
  if (!bot) return { status: "rejected", reason: "unknown-bot" };

  // Outside `try`: a connection that breaks is not a bad message, so the sender must deliver it again.
  const raw = input.raw instanceof ReadableStream ? await new Response(input.raw).arrayBuffer() : input.raw;
  let email: Email;
  try {
    email = await PostalMime.parse(raw);
  } catch {
    return { status: "rejected", reason: "bad-message" };
  }

  const verdict = authorizeSender({
    from: fromAddress(email),
    allowed: [owner.accountEmail, ...owner.allowedSenders],
    authenticationResults: header(email, "authentication-results"),
    requireAuth: port.requireAuth,
  });
  if (!verdict.ok) return { status: "rejected", reason: verdict.reason };

  const messageId =
    normalizeMessageId(email.messageId) ?? `local-${await contentId(email, input.to, port.now())}@${port.domain}`;
  const parents = threadParentIds(email.inReplyTo, email.references);
  const known = await port.findMessage(owner.userId, bot.id, messageId);
  if (known && !known.runId) return { status: "duplicate", emailThreadId: known.thread.id };

  // Two deliveries at the same time, or one after a failure, get the same ids.
  const key = await sha256(JSON.stringify([bot.id, messageId]));
  const runId = known?.runId ?? `run_${key}`;
  const subject = emailLine(email.subject);
  const existing = known?.thread ?? (parents.length > 0 ? await port.findThread(owner.userId, bot.id, parents) : null);
  const thread =
    existing ??
    (await port.createThread({
      userId: owner.userId,
      botId: bot.id,
      subject,
      counterpart: verdict.sender,
      id: `eml_${key}`,
      threadId: `email_${key}`,
    }));
  if (!known) {
    await port.recordMessage({
      userId: owner.userId,
      emailThreadId: thread.id,
      messageId,
      direction: "in",
      // Oldest first, like a `References` header.
      references: [...parents].reverse(),
      runId,
    });
  }

  const sender = bareAddress(verdict.sender) ?? verdict.sender;
  const text = fullText(email);
  const result = await port.startRun(owner.userId, bot.id, {
    kind: "email",
    runId,
    targetId: thread.id,
    threadId: thread.threadId,
    prompt: emailPrompt({ from: sender, subject, body: readableBody(email) }),
    systemPrompt: emailSystemPrompt({ sender, subject: subject || thread.subject, emailThreadId: thread.id }),
    meta: { emailThreadId: thread.id, messageId, subject: subject || thread.subject },
    email: {
      name: emailLine(email.from?.name) || null,
      from: sender,
      to: bareAddress(input.to) ?? input.to,
      subject,
      text: text.slice(0, EMAIL_BODY_MAX),
      cut: text.length > EMAIL_BODY_MAX,
    },
  });
  if (result.repeated) return { status: "duplicate", emailThreadId: thread.id };
  return {
    status: result.status,
    emailThreadId: thread.id,
    threadId: thread.threadId,
    runId: result.runId,
    botId: bot.id,
    userId: owner.userId,
    newThread: existing === null,
  };
}
