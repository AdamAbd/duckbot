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
  hasMessage(userId: string, messageId: string): Promise<boolean>;
  createThread(input: { userId: string; botId: string; subject: string; counterpart: string }): Promise<EmailThreadRef>;
  /** False: this message is already there (the provider delivered it two times). */
  recordMessage(input: {
    userId: string;
    emailThreadId: string;
    messageId: string;
    direction: "in" | "out";
    references: string[];
  }): Promise<boolean>;
  startRun(userId: string, botId: string, input: StartSurfaceRunInput): Promise<StartSurfaceRunResult>;
  newId(): string;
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

/** An email without a `Message-ID`: the same date and content give the same id. */
async function contentId(email: Email, to: string): Promise<string | null> {
  if (!email.date) return null;
  const content = JSON.stringify([email.date, fromAddress(email), to, email.subject, email.text, email.html]);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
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

  let email: Email;
  try {
    email = await PostalMime.parse(input.raw);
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
    normalizeMessageId(email.messageId) ?? `local-${(await contentId(email, input.to)) ?? port.newId()}@${port.domain}`;
  const parents = threadParentIds(email.inReplyTo, email.references);
  if (await port.hasMessage(owner.userId, messageId)) {
    const known = await port.findThread(owner.userId, bot.id, [messageId]);
    return { status: "duplicate", emailThreadId: known?.id ?? null };
  }

  const subject = emailLine(email.subject);
  const existing = parents.length > 0 ? await port.findThread(owner.userId, bot.id, parents) : null;
  const thread =
    existing ??
    (await port.createThread({ userId: owner.userId, botId: bot.id, subject, counterpart: verdict.sender }));
  const recorded = await port.recordMessage({
    userId: owner.userId,
    emailThreadId: thread.id,
    messageId,
    direction: "in",
    // Oldest first, like a `References` header.
    references: [...parents].reverse(),
  });

  // Two deliveries at the same time: only the first one starts work.
  if (!recorded) return { status: "duplicate", emailThreadId: thread.id };

  const sender = bareAddress(verdict.sender) ?? verdict.sender;
  const text = fullText(email);
  const result = await port.startRun(owner.userId, bot.id, {
    kind: "email",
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
