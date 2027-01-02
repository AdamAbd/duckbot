import { requestResend, ResendFailure } from "./resend";
import { TemporaryRefusal } from "../messaging";
import { EMAIL_DAILY_LIMIT_CODE, secondsUntilUtcMidnight } from "@duckbot/domain";

/**
 * Outbound email seam (M8). Default: Cloudflare Email Service `send_email` binding. Optional:
 * BYOK Resend with a User-owned domain (key in Vault, bound to `api.resend.com`). Dev and E2E use
 * the fake outbox in KV: no real mail leaves the machine.
 */

export interface OutboundEmail {
  from: { email: string; name: string };
  to: string;
  subject: string;
  text: string;
  /** `In-Reply-To` and `References` for replies. */
  headers: Record<string, string>;
}

export interface EmailSender {
  send(mail: OutboundEmail, idempotency?: string): Promise<{ messageId: string }>;
}

/** A send failure with the provider code (`E_DAILY_LIMIT_EXCEEDED`, `E_RECIPIENT_NOT_ALLOWED`, ...). */
export class EmailSendError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "EmailSendError";
  }
}

/**
 * The provider refused the email before it accepted it, so it was certainly not sent. `E_DELIVERY_FAILED`,
 * `E_INTERNAL_SERVER_ERROR` and unknown codes do not prove that.
 */
export function isRefusal(code: string): boolean {
  return (
    /^RESEND_4\d\d$/.test(code) ||
    /^E_(VALIDATION|FIELD|TOO_MANY|SENDER|EMAIL_SENDING_NOT_READY|RECIPIENT|ACCOUNT|CONTENT|HEADERS?)(_|$)/.test(code)
  );
}

/** Minimal shape of the Workers `send_email` binding (builder form). */
export interface SendEmailBinding {
  send(message: {
    from: string | { email: string; name: string };
    to: string;
    subject: string;
    text: string;
    headers?: Record<string, string>;
  }): Promise<{ messageId: string }>;
}

export function cloudflareSender(binding: SendEmailBinding): EmailSender {
  return {
    async send(mail) {
      try {
        return await binding.send({
          from: mail.from,
          to: mail.to,
          subject: mail.subject,
          text: mail.text,
          ...(Object.keys(mail.headers).length > 0 ? { headers: mail.headers } : {}),
        });
      } catch (error) {
        const code =
          error instanceof Error && "code" in error ? String((error as { code: unknown }).code) : "E_UNKNOWN";
        if (code === "E_RATE_LIMIT_EXCEEDED") throw new TemporaryRefusal();
        throw new EmailSendError(code, "The email service refused the email");
      }
    },
  };
}

/** `"Name" <address>`. A Bot name cannot add a second address or a header. */
function sender({ name, email }: OutboundEmail["from"]) {
  const safe = name
    .replace(/\p{Cc}+/gu, " ")
    .replace(/["\\]/g, "\\$&")
    .trim();
  return safe ? `"${safe}" <${email}>` : email;
}

/** BYOK Resend (`POST /emails`). 429 with a daily quota maps to the same daily-limit code. */
export function resendSender(opts: { apiKey: string; fetch?: typeof fetch }): EmailSender {
  return {
    async send(mail, idempotency) {
      try {
        const data = await requestResend(
          opts.apiKey,
          "/emails",
          opts.fetch ?? fetch,
          {
            from: sender(mail.from),
            to: [mail.to],
            subject: mail.subject,
            text: mail.text,
            headers: mail.headers,
          },
          idempotency,
        );
        if (
          !data ||
          typeof data !== "object" ||
          !("id" in data) ||
          typeof data.id !== "string" ||
          !/^[a-zA-Z0-9-]+$/.test(data.id)
        )
          throw new ResendFailure();
        return { messageId: data.id };
      } catch (error) {
        if (error instanceof ResendFailure) {
          if (error.status === 429 && error.reason === "daily_quota_exceeded")
            throw new EmailSendError(EMAIL_DAILY_LIMIT_CODE, "Daily email limit reached");
          if (error.status === 429 && error.reason === "rate_limit_exceeded") throw new TemporaryRefusal(error.retryMs);
          throw new EmailSendError("RESEND_" + error.status, "Check your Resend connection.");
        }
        throw new EmailSendError("RESEND_0", "Check your Resend connection.");
      }
    },
  };
}

/** KV keys of the fake outbox (dev and E2E only). */
export const FAKE_OUTBOX_KEY = "email:fake-outbox";
export const FAKE_LIMIT_KEY = "email:fake-limit";

export interface FakeOutboxEntry extends OutboundEmail {
  messageId: string;
  sentAt: string;
}

/** Dev/E2E sender: append to a KV list. `FAKE_LIMIT_KEY` = `on` simulates a full daily quota. */
export function fakeOutboxSender(kv: KVNamespace, domain: string): EmailSender {
  return {
    async send(mail) {
      if ((await kv.get(FAKE_LIMIT_KEY)) === "on") {
        throw new EmailSendError(EMAIL_DAILY_LIMIT_CODE, "Daily email limit reached");
      }
      const messageId = `${crypto.randomUUID()}@${domain || "duckbot.test"}`;
      const list = ((await kv.get(FAKE_OUTBOX_KEY, "json")) as FakeOutboxEntry[] | null) ?? [];
      list.push({ ...mail, messageId, sentAt: new Date().toISOString() });
      await kv.put(FAKE_OUTBOX_KEY, JSON.stringify(list.slice(-50)));
      return { messageId };
    },
  };
}

/** KV flag for "the daily send quota is full today" (shown on the send-preview card). */
export const DAILY_LIMIT_KEY = "email:daily-limit";

export async function markDailyLimit(kv: KVNamespace, now: Date): Promise<void> {
  await kv.put(DAILY_LIMIT_KEY, now.toISOString(), { expirationTtl: secondsUntilUtcMidnight(now) });
}

export async function dailyLimitReached(kv: KVNamespace): Promise<boolean> {
  return (await kv.get(DAILY_LIMIT_KEY)) !== null;
}
