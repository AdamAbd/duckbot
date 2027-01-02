import {
  isValidTelegramToken,
  publicHttpsOrigin,
  TELEGRAM_LINK_TTL_MS,
  TELEGRAM_START_CODE_RE,
  TELEGRAM_TOKEN_ERROR,
  TELEGRAM_WEBHOOK_SECRET_RE,
  type TelegramActionResult,
  type TelegramSettingsView,
  type UpdateTelegramSettingsInput,
} from "@duckbot/domain";
import { z } from "zod";
import type { SealedSecret } from "../../permissions/vault-crypto";
import { deleteWebhook, getMe, sendMessage, setWebhook, TelegramFailure } from "./client";

/**
 * Stored in UserHub KV under `"telegram:connection"`.
 * Only the minimum Telegram fields are stored. No contacts, no plain-text token, no plain-text link code.
 */
export interface StoredTelegram {
  botId: string;
  botUsername: string;
  token: SealedSecret;
  hookId: string;
  webhookSecret: SealedSecret;
  link?: {
    hash: string;
    expiresAt: number;
    used: boolean;
  };
  account?: {
    telegramUserId: string;
    chatId: string;
    username: string | null;
    firstName: string | null;
    linkedAt: number;
  };
  answeringBotId: string;
  sendApprovals: boolean;
  sendFinishedWork: boolean;
}

export interface TelegramPort {
  origin?: string;
  apiBaseUrl?: string;
  now(): number;
  read(): Promise<StoredTelegram | undefined>;
  write(state: StoredTelegram): Promise<void>;
  clear(): Promise<void>;
  seal(value: string, id: string): Promise<SealedSecret>;
  open(sealed: SealedSecret, id: string): Promise<string>;
  defaultBotId(): Promise<string>;
  hasBot(botId: string): Promise<boolean>;
  claimBot(input: { hookId: string; telegramBotId: string }): Promise<boolean>;
  claimAccount(input: { hookId: string; telegramUserId: string; linkedAt: number }): Promise<boolean>;
  releaseClaim(): Promise<void>;
  transport: typeof fetch;
}

function randomBase64Url(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  let binary = "";
  for (const b of buf) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sha256Bytes(text: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return new Uint8Array(digest);
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = await sha256Bytes(text);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time comparison via fixed-length SHA-256 digests so neither content nor length leaks timing. */
export async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const [da, db] = await Promise.all([sha256Bytes(a), sha256Bytes(b)]);
  let diff = 0;
  for (let i = 0; i < da.length; i++) diff |= da[i]! ^ db[i]!;
  return diff === 0;
}

const TelegramUpdateSchema = z.object({
  update_id: z.number().optional(),
  message: z
    .object({
      chat: z
        .object({
          id: z.union([z.number(), z.string()]),
          type: z.string(),
        })
        .optional(),
      from: z
        .object({
          id: z.union([z.number(), z.string()]),
          is_bot: z.boolean().optional(),
          username: z.string().optional(),
          first_name: z.string().optional(),
        })
        .optional(),
      text: z.string().optional(),
    })
    .optional(),
});

function extractStartCode(text: string | undefined, botUsername: string): string | null {
  if (!text) return null;
  const trimmed = text.trim();
  const match = /^\/start(?:@([A-Za-z0-9_]+))?\s+([A-Za-z0-9_-]{1,64})$/.exec(trimmed);
  if (!match) return null;
  const mentioned = match[1];
  if (mentioned && mentioned.toLowerCase() !== botUsername.toLowerCase()) return null;
  const code = match[2]!;
  return TELEGRAM_START_CODE_RE.test(code) ? code : null;
}

export class TelegramConnection {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly port: TelegramPort) {}

  private serialize<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => {});
    return next;
  }

  private publicOrigin(): string | null {
    return publicHttpsOrigin(this.port.origin);
  }

  private clientOptions() {
    return { transport: this.port.transport, baseUrl: this.port.apiBaseUrl };
  }

  private toView(state: StoredTelegram | undefined): TelegramSettingsView {
    const publicUrlReady = this.publicOrigin() !== null;
    if (!state) {
      return {
        status: "disconnected",
        publicUrlReady,
        botUsername: null,
        account: null,
        answeringBotId: null,
        sendApprovals: true,
        sendFinishedWork: false,
        linkExpiresAt: null,
      };
    }
    if (state.account) {
      return {
        status: "connected",
        publicUrlReady,
        botUsername: state.botUsername,
        account: {
          username: state.account.username,
          firstName: state.account.firstName,
          linkedAt: state.account.linkedAt,
        },
        answeringBotId: state.answeringBotId,
        sendApprovals: state.sendApprovals,
        sendFinishedWork: state.sendFinishedWork,
        linkExpiresAt: null,
      };
    }
    return {
      status: "waiting",
      publicUrlReady,
      botUsername: state.botUsername,
      account: null,
      answeringBotId: state.answeringBotId,
      sendApprovals: state.sendApprovals,
      sendFinishedWork: state.sendFinishedWork,
      // A used code without an account failed: the User needs a new one.
      linkExpiresAt: state.link && !state.link.used ? state.link.expiresAt : null,
    };
  }

  async view(): Promise<TelegramSettingsView> {
    return this.toView(await this.port.read());
  }

  async secretValues(): Promise<string[]> {
    const state = await this.port.read();
    if (!state) return [];
    const values: string[] = [];
    const [token, secret] = await Promise.all([
      this.port.open(state.token, state.botId).catch(() => null),
      this.port.open(state.webhookSecret, state.hookId).catch(() => null),
    ]);
    if (token) values.push(token);
    if (secret) values.push(secret);
    return values;
  }

  async connect(rawToken: string): Promise<TelegramActionResult> {
    return this.serialize(async () => {
      const origin = this.publicOrigin();
      if (!origin) {
        throw new TelegramFailure(
          "bad_request",
          "This server needs a public HTTPS address (DUCKBOT_PUBLIC_URL) before Telegram can connect.",
          400,
        );
      }
      const token = rawToken.trim();
      if (!isValidTelegramToken(token)) {
        throw new TelegramFailure("invalid_token", TELEGRAM_TOKEN_ERROR, 400);
      }
      const current = await this.port.read();
      if (current?.account) {
        throw new TelegramFailure("conflict", "Disconnect Telegram first.", 409);
      }

      const me = await getMe(token, this.clientOptions());
      const botId = String(me.id);
      const hookId = crypto.randomUUID();
      const webhookSecret = randomBase64Url(32); // 256 bits
      const linkCode = randomBase64Url(24); // 192 bits (>= 128 bits), 32 base64url chars
      const linkHash = await sha256Hex(linkCode);

      // Claim the bot ID in D1 BEFORE registering the webhook so another User's webhook is never overwritten.
      const claimed = await this.port.claimBot({ hookId, telegramBotId: botId });
      if (!claimed) {
        throw new TelegramFailure(
          "conflict",
          "Could not connect this Telegram bot. Make a new bot with BotFather and try again.",
          409,
        );
      }

      try {
        await setWebhook(
          token,
          {
            url: `${origin}/api/webhooks/telegram/${hookId}`,
            secretToken: webhookSecret,
            allowedUpdates: ["message"],
            dropPendingUpdates: true,
          },
          this.clientOptions(),
        );
      } catch (error) {
        // Restore prior pending claim if one existed; otherwise release the failed claim.
        if (current) {
          await this.port.claimBot({ hookId: current.hookId, telegramBotId: current.botId }).catch(() => {});
        } else {
          await this.port.releaseClaim().catch(() => {});
        }
        throw error;
      }

      // If replacing an earlier unlinked bot, best-effort remove its old webhook.
      if (current && current.botId !== botId) {
        const oldToken = await this.port.open(current.token, current.botId).catch(() => null);
        if (oldToken) await deleteWebhook(oldToken, this.clientOptions()).catch(() => {});
      }

      const [sealedToken, sealedSecret, defaultBotId] = await Promise.all([
        this.port.seal(token, botId),
        this.port.seal(webhookSecret, hookId),
        this.port.defaultBotId(),
      ]);

      const state: StoredTelegram = {
        botId,
        botUsername: me.username,
        token: sealedToken,
        hookId,
        webhookSecret: sealedSecret,
        link: {
          hash: linkHash,
          expiresAt: this.port.now() + TELEGRAM_LINK_TTL_MS,
          used: false,
        },
        answeringBotId: current?.answeringBotId ?? defaultBotId,
        sendApprovals: current?.sendApprovals ?? true,
        sendFinishedWork: current?.sendFinishedWork ?? false,
      };
      await this.port.write(state);

      return {
        settings: this.toView(state),
        linkUrl: `https://t.me/${me.username}?start=${linkCode}`,
      };
    });
  }

  async newCode(): Promise<TelegramActionResult> {
    return this.serialize(async () => {
      const current = await this.port.read();
      if (!current) {
        throw new TelegramFailure("bad_request", "Connect a Telegram bot first.", 400);
      }
      if (current.account) {
        throw new TelegramFailure("conflict", "Telegram is already connected.", 409);
      }
      const linkCode = randomBase64Url(24);
      const linkHash = await sha256Hex(linkCode);
      const next: StoredTelegram = {
        ...current,
        link: {
          hash: linkHash,
          expiresAt: this.port.now() + TELEGRAM_LINK_TTL_MS,
          used: false,
        },
      };
      await this.port.write(next);
      return {
        settings: this.toView(next),
        linkUrl: `https://t.me/${next.botUsername}?start=${linkCode}`,
      };
    });
  }

  async disconnect(): Promise<TelegramActionResult> {
    return this.serialize(async () => {
      const current = await this.port.read();
      if (!current) {
        await this.port.releaseClaim().catch(() => {});
        return { settings: this.toView(undefined), webhookRemoved: true };
      }

      let webhookRemoved = true;
      try {
        const token = await this.port.open(current.token, current.botId);
        await deleteWebhook(token, this.clientOptions(), true);
      } catch (error) {
        // A 401/404 means the token is already revoked or invalid at Telegram.
        if (error instanceof TelegramFailure && error.kind === "invalid_token") {
          webhookRemoved = true;
        } else {
          webhookRemoved = false;
        }
      }

      // Local token, webhook secret, and link always go away even if Telegram does not answer.
      await this.port.clear();
      await this.port.releaseClaim();

      return {
        settings: this.toView(undefined),
        webhookRemoved,
      };
    });
  }

  async update(input: UpdateTelegramSettingsInput): Promise<TelegramSettingsView> {
    return this.serialize(async () => {
      const current = await this.port.read();
      if (!current?.account) {
        throw new TelegramFailure("bad_request", "Telegram is not connected.", 400);
      }
      if (input.answeringBotId !== undefined) {
        const exists = await this.port.hasBot(input.answeringBotId);
        if (!exists) throw new TelegramFailure("bad_request", "Bot not found.", 404);
      }
      const next: StoredTelegram = {
        ...current,
        answeringBotId: input.answeringBotId ?? current.answeringBotId,
        sendApprovals: input.sendApprovals ?? current.sendApprovals,
        sendFinishedWork: input.sendFinishedWork ?? current.sendFinishedWork,
      };
      await this.port.write(next);
      return this.toView(next);
    });
  }

  async onBotDeleted(deletedBotId: string, fallbackBotId: string): Promise<void> {
    await this.serialize(async () => {
      const current = await this.port.read();
      if (!current || current.answeringBotId !== deletedBotId) return;
      await this.port.write({ ...current, answeringBotId: fallbackBotId });
    });
  }

  /**
   * Verify `X-Telegram-Bot-Api-Secret-Token` in constant time and process `/start <code>` linking.
   * Returns `false` when the secret header or hookId does not match (caller responds 401/404).
   * Returns `true` for authenticated updates (caller responds 200 quickly).
   */
  async receiveWebhook(hookId: string, secretHeader: string, rawBody: ArrayBuffer): Promise<boolean> {
    if (!TELEGRAM_WEBHOOK_SECRET_RE.test(secretHeader)) return false;

    return this.serialize(async () => {
      const current = await this.port.read();
      if (!current || current.hookId !== hookId) return false;
      const expectedSecret = await this.port.open(current.webhookSecret, current.hookId).catch(() => null);
      if (!expectedSecret || !(await constantTimeEqual(secretHeader, expectedSecret))) return false;

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(rawBody));
      } catch {
        return true;
      }

      const update = TelegramUpdateSchema.safeParse(parsedJson);
      if (!update.success) return true;
      const message = update.data.message;
      if (!message?.chat || !message.from) return true;
      // Only a private chat from a human account can link.
      if (message.chat.type !== "private" || message.from.is_bot) return true;

      const code = extractStartCode(message.text, current.botUsername);
      if (!code) {
        // M27-2: unlinked messages start nothing; linked chat arrives in M27-3.
        return true;
      }

      // Already connected or no active link code: change nothing.
      if (current.account || !current.link || current.link.used || current.link.expiresAt <= this.port.now()) {
        return true;
      }

      const candidateHash = await sha256Hex(code);
      if (!(await constantTimeEqual(candidateHash, current.link.hash))) {
        return true;
      }

      // Mark the one-time code used BEFORE any external/D1 call.
      const consumed: StoredTelegram = {
        ...current,
        link: { ...current.link, used: true },
      };
      await this.port.write(consumed);

      const telegramUserId = String(message.from.id);
      const chatId = String(message.chat.id);
      const linkedAt = this.port.now();
      const claimed = await this.port.claimAccount({ hookId, telegramUserId, linkedAt });
      const token = await this.port.open(current.token, current.botId).catch(() => null);

      if (!claimed) {
        // Account is already linked to another User; do not reveal that fact.
        if (token) {
          await sendMessage(
            token,
            { chatId, text: "Could not link this Telegram account. Try again in Duck Bot." },
            this.clientOptions(),
          ).catch(() => {});
        }
        return true;
      }

      const username = message.from.username ? message.from.username.slice(0, 64) : null;
      const firstName = message.from.first_name ? message.from.first_name.slice(0, 64) : null;
      const linked: StoredTelegram = {
        ...consumed,
        account: {
          telegramUserId,
          chatId,
          username,
          firstName,
          linkedAt,
        },
      };
      await this.port.write(linked);

      // Figma M105 Start confirmation message.
      if (token) {
        const greeting = firstName
          ? `Hi ${firstName}. You are connected. Write to me here as you do in Duck Bot.`
          : "You are connected. Write to me here as you do in Duck Bot.";
        await sendMessage(token, { chatId, text: greeting }, this.clientOptions()).catch(() => {});
      }

      return true;
    });
  }
}
