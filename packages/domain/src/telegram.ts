import { z } from "zod";
import { Id } from "./ids";

/** Link code lifetime (10 minutes). */
export const TELEGRAM_LINK_TTL_MS = 10 * 60 * 1000;

/** Exact error shown when Telegram rejects a bot token or its format is invalid. */
export const TELEGRAM_TOKEN_ERROR = "Telegram does not know this token.";

/** Telegram bot token: `<numeric_id>:<secret>`. Validated before any URL interpolation. */
export const TELEGRAM_TOKEN_RE = /^\d{5,20}:[A-Za-z0-9_-]{20,128}$/;

/** Telegram deep-link `start` parameter: 1-64 characters of A-Z, a-z, 0-9, `_`, `-`. */
export const TELEGRAM_START_CODE_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** Telegram `X-Telegram-Bot-Api-Secret-Token` header: 1-256 characters of A-Z, a-z, 0-9, `_`, `-`. */
export const TELEGRAM_WEBHOOK_SECRET_RE = /^[A-Za-z0-9_-]{1,256}$/;

export function isValidTelegramToken(token: string): boolean {
  return TELEGRAM_TOKEN_RE.test(token);
}

/**
 * Check that a configured origin is a public HTTPS URL (no localhost, loopback, or private IP).
 * Returns the normalized origin without a trailing slash, or null when not public HTTPS.
 */
export function publicHttpsOrigin(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host === "::1" ||
    host === "[::1]" ||
    host === "0.0.0.0" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.startsWith("127.") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    host.startsWith("169.254.") ||
    /^172\.(?:1[6-9]|2\d|3[01])\./.test(host) ||
    /^\[?(?:fc|fd|fe80)/i.test(host)
  ) {
    return null;
  }
  return url.origin;
}

export const TelegramAccountView = z.object({
  username: z.string().nullable(),
  firstName: z.string().nullable(),
  linkedAt: z.number().int(),
});
export type TelegramAccountView = z.infer<typeof TelegramAccountView>;

export const TelegramSettingsView = z.object({
  status: z.enum(["disconnected", "waiting", "connected"]),
  publicUrlReady: z.boolean(),
  botUsername: z.string().nullable(),
  account: TelegramAccountView.nullable(),
  answeringBotId: Id.nullable(),
  sendApprovals: z.boolean(),
  sendFinishedWork: z.boolean(),
  linkExpiresAt: z.number().int().nullable(),
});
export type TelegramSettingsView = z.infer<typeof TelegramSettingsView>;

export const ConnectTelegramInput = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("connect"),
    token: z.string().trim().min(1).max(256),
  }),
  z.object({ action: z.literal("new-code") }),
  z.object({ action: z.literal("disconnect") }),
]);
export type ConnectTelegramInput = z.infer<typeof ConnectTelegramInput>;

export const TelegramActionResult = z.object({
  settings: TelegramSettingsView,
  linkUrl: z.string().nullable().optional(),
  webhookRemoved: z.boolean().optional(),
});
export type TelegramActionResult = z.infer<typeof TelegramActionResult>;

export const UpdateTelegramSettingsInput = z.object({
  answeringBotId: Id.optional(),
  sendApprovals: z.boolean().optional(),
  sendFinishedWork: z.boolean().optional(),
});
export type UpdateTelegramSettingsInput = z.infer<typeof UpdateTelegramSettingsInput>;
