import {
  botEmailAddress,
  defaultEmailHandle,
  type EmailSettingsView,
  type UpdateEmailSettingsInput,
} from "@duckbot/domain";
import {
  codedError,
  dailyLimitReached,
  emailConfig,
  EmailStore,
  errorFields,
  logEvent,
  processInboundEmail,
  rejectText,
} from "@duckbot/harness";
import { and, eq, ne } from "drizzle-orm";
import { hubStub, botStub, listBots } from "./bots";
import { db, schema } from "./db";
import { env } from "./env";

/**
 * M8 Email Surface in the Worker: the `email()` handler (one Email Routing catch-all rule) and
 * Settings > Email data. Inbound mail never trusts the address for more than a lookup key: the
 * handle names one `email_settings` row, then the Bot is looked up inside that User's own Bots.
 */

export async function handleInboundEmail(message: ForwardableEmailMessage): Promise<void> {
  const config = emailConfig(env);
  if (!config.domain) {
    message.setReject("Address not accepted");
    return;
  }
  const store = new EmailStore(env.DB);
  try {
    const result = await processInboundEmail(
      { to: message.to, raw: message.raw },
      store.inboundPort({
        domain: config.domain,
        requireAuth: config.requireAuth,
        startRun: async (userId, botId, input) => (await botStub(userId, botId)).startSurfaceRun(input),
      }),
    );
    if (result.status === "rejected") {
      logEvent("warn", "email.rejected", { reason: result.reason });
      message.setReject(rejectText(result.reason));
      return;
    }
    if (result.status === "duplicate") {
      logEvent("info", "email.duplicate", { emailThreadId: result.emailThreadId });
      return;
    }
    logEvent("info", "email.received", {
      userId: result.userId,
      botId: result.botId,
      emailThreadId: result.emailThreadId,
      runId: result.runId,
      status: result.status,
      newThread: result.newThread,
    });
  } catch (error) {
    logEvent("error", "email.failed", errorFields(error));
    // Email Routing then answers with a temporary error, and the mail server delivers the email again.
    // `setReject()` is permanent: the email would be lost. The first error can hold text of the email, and Workers
    // Logs saves the message of this one.
    throw new Error("Email delivery failed");
  }
}

export async function settingsRow(userId: string, accountEmail: string) {
  const row = await db.select().from(schema.emailSettings).where(eq(schema.emailSettings.userId, userId)).get();
  if (row) return row;
  // First visit: a handle from the account email. Handles are unique on the domain.
  const base = defaultEmailHandle(accountEmail);
  for (let i = 0; i < 20; i += 1) {
    const handle = i === 0 ? base : `${base.slice(0, 28)}-${Math.floor(Math.random() * 900 + 100)}`;
    const taken = await db.select().from(schema.emailSettings).where(eq(schema.emailSettings.handle, handle)).get();
    if (taken) continue;
    await db.insert(schema.emailSettings).values({ userId, handle, allowedSenders: [] }).onConflictDoNothing().run();
    const created = await db.select().from(schema.emailSettings).where(eq(schema.emailSettings.userId, userId)).get();
    if (created) return created;
  }
  throw codedError("conflict", "Could not pick an email handle. Try again.");
}

export async function getEmailSettings(userId: string, accountEmail: string): Promise<EmailSettingsView> {
  const config = emailConfig(env);
  const row = await settingsRow(userId, accountEmail);
  const connection = await (await hubStub(userId)).emailConnection();
  const domain = connection ? (connection.status === "verified" ? connection.domain : "") : config.domain;
  const bots = await listBots(userId);
  const account = accountEmail.toLowerCase();
  return {
    connection,
    configured: domain !== "",
    domain: domain || null,
    handle: row.handle,
    addresses: domain
      ? bots.map((b) => ({
          botId: b.id,
          botSlug: b.slug,
          botName: b.name,
          address: connection ? b.slug + "@" + domain : botEmailAddress(b.slug, row.handle, domain),
        }))
      : [],
    allowedSenders: [account, ...row.allowedSenders.filter((a) => a !== account)],
    accountEmail: account,
    dailyLimitReached: !connection && (await dailyLimitReached(env.KV)),
    provider: connection || config.provider === "resend" ? "resend" : "cloudflare",
  };
}

export async function updateEmailSettings(
  userId: string,
  accountEmail: string,
  input: UpdateEmailSettingsInput,
): Promise<EmailSettingsView> {
  await settingsRow(userId, accountEmail);
  if (input.handle) {
    const taken = await db
      .select()
      .from(schema.emailSettings)
      .where(and(eq(schema.emailSettings.handle, input.handle), ne(schema.emailSettings.userId, userId)))
      .get();
    if (taken) throw codedError("conflict", "That handle is taken");
  }
  const account = accountEmail.toLowerCase();
  await db
    .update(schema.emailSettings)
    .set({
      ...(input.handle ? { handle: input.handle } : {}),
      ...(input.allowedSenders
        ? { allowedSenders: [...new Set(input.allowedSenders.filter((a) => a !== account))] }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(schema.emailSettings.userId, userId))
    .run();
  logEvent("info", "email.settings_updated", { userId });
  return getEmailSettings(userId, accountEmail);
}
