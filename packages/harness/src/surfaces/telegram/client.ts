import { isValidTelegramToken, TELEGRAM_TOKEN_ERROR } from "@duckbot/domain";
import { z } from "zod";

export const TELEGRAM_DEFAULT_BASE_URL = "https://api.telegram.org";

export type TelegramFailureKind = "invalid_token" | "rate_limited" | "unavailable" | "bad_request" | "conflict";

/** Never includes the bot token or request URL. */
export class TelegramFailure extends Error {
  constructor(
    readonly kind: TelegramFailureKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "TelegramFailure";
  }
}

export interface TelegramClientOptions {
  transport: typeof fetch;
  baseUrl?: string;
}

const TelegramEnvelope = z.object({
  ok: z.boolean(),
  error_code: z.number().optional(),
  result: z.unknown().optional(),
});

const TelegramBotSchema = z.object({
  id: z.number().int().positive(),
  is_bot: z.boolean(),
  username: z.string().min(1),
  first_name: z.string().optional(),
});

export type TelegramBotInfo = z.infer<typeof TelegramBotSchema>;

async function callTelegramApi(
  token: string,
  method: string,
  body: Record<string, unknown> | undefined,
  options: TelegramClientOptions,
): Promise<unknown> {
  if (!isValidTelegramToken(token)) {
    throw new TelegramFailure("invalid_token", TELEGRAM_TOKEN_ERROR, 400);
  }
  const base = (options.baseUrl || TELEGRAM_DEFAULT_BASE_URL).replace(/\/+$/, "");
  const url = `${base}/bot${token}/${method}`;
  let response: Response;
  try {
    response = await options.transport(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    // Never rethrow fetch errors: they may contain the request URL with the bot token.
    throw new TelegramFailure("unavailable", "Could not reach Telegram. Try again.");
  }

  if (response.status === 401 || response.status === 404) {
    throw new TelegramFailure("invalid_token", TELEGRAM_TOKEN_ERROR, response.status);
  }
  if (response.status === 429) {
    throw new TelegramFailure("rate_limited", "Telegram is busy. Try again in a moment.", 429);
  }
  if (response.status >= 500) {
    throw new TelegramFailure("unavailable", "Could not reach Telegram. Try again.", response.status);
  }

  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    throw new TelegramFailure("unavailable", "Could not reach Telegram. Try again.", response.status);
  }

  const parsed = TelegramEnvelope.safeParse(raw);
  if (!parsed.success) {
    throw new TelegramFailure("unavailable", "Could not reach Telegram. Try again.", response.status);
  }
  if (!parsed.data.ok) {
    const code = parsed.data.error_code ?? response.status;
    if (code === 401 || code === 404) throw new TelegramFailure("invalid_token", TELEGRAM_TOKEN_ERROR, code);
    if (code === 429) throw new TelegramFailure("rate_limited", "Telegram is busy. Try again in a moment.", 429);
    throw new TelegramFailure("unavailable", "Telegram refused the request. Try again.", code);
  }
  return parsed.data.result;
}

export async function getMe(token: string, options: TelegramClientOptions): Promise<TelegramBotInfo> {
  const result = await callTelegramApi(token, "getMe", {}, options);
  const parsed = TelegramBotSchema.safeParse(result);
  if (!parsed.success || !parsed.data.is_bot) {
    throw new TelegramFailure("unavailable", "Could not read the Telegram bot details. Try again.");
  }
  return parsed.data;
}

export async function setWebhook(
  token: string,
  input: { url: string; secretToken: string; allowedUpdates: string[]; dropPendingUpdates?: boolean },
  options: TelegramClientOptions,
): Promise<void> {
  await callTelegramApi(
    token,
    "setWebhook",
    {
      url: input.url,
      secret_token: input.secretToken,
      allowed_updates: input.allowedUpdates,
      drop_pending_updates: input.dropPendingUpdates ?? true,
    },
    options,
  );
}

export async function deleteWebhook(
  token: string,
  options: TelegramClientOptions,
  dropPendingUpdates = true,
): Promise<void> {
  await callTelegramApi(token, "deleteWebhook", { drop_pending_updates: dropPendingUpdates }, options);
}

export async function sendMessage(
  token: string,
  input: { chatId: string | number; text: string },
  options: TelegramClientOptions,
): Promise<void> {
  await callTelegramApi(token, "sendMessage", { chat_id: input.chatId, text: input.text }, options);
}
