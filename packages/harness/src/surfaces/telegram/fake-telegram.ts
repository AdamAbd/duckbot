export interface FakeTelegramBot {
  token: string;
  id: number;
  username: string;
  firstName?: string;
}

export interface FakeTelegramWebhook {
  url: string;
  secretToken?: string;
  allowedUpdates?: string[];
  dropPendingUpdates?: boolean;
}

export interface FakeTelegramSentMessage {
  token: string;
  chatId: string | number;
  text: string;
}

export type FakeTelegramFault =
  | { kind: "status"; status: number; description?: string; methods?: string[] }
  | { kind: "network"; message?: string; methods?: string[] };

/**
 * Stateful local fake of the Telegram Bot API (`getMe`, `setWebhook`, `deleteWebhook`, `sendMessage`).
 * Used by unit tests and web E2E tests. Never touches the network.
 */
export class FakeTelegramApi {
  readonly bots = new Map<string, FakeTelegramBot>();
  readonly webhooks = new Map<string, FakeTelegramWebhook>();
  readonly sent: FakeTelegramSentMessage[] = [];
  readonly calls: Array<{ method: string; token: string; body: Record<string, unknown> }> = [];
  fault: FakeTelegramFault | null = null;

  constructor(initialBots: FakeTelegramBot[] = []) {
    for (const bot of initialBots) this.bots.set(bot.token, bot);
  }

  addBot(bot: FakeTelegramBot): void {
    this.bots.set(bot.token, bot);
  }

  async handle(url: string, init?: RequestInit): Promise<Response> {
    const parsed = new URL(url);
    const match = /^\/bot([^/]+)\/([A-Za-z]+)$/.exec(parsed.pathname);
    if (!match) return Response.json({ ok: false, error_code: 404, description: "Not Found" }, { status: 404 });
    const token = match[1]!;
    const method = match[2]!;
    const body = init?.body && typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    this.calls.push({ method, token, body });

    if (this.fault && (!this.fault.methods || this.fault.methods.includes(method))) {
      if (this.fault.kind === "network") {
        // Mimic a fetch error that includes the URL, to prove Duck Bot never leaks the token in errors.
        throw new TypeError(`${this.fault.message ?? "fetch failed"}: ${url}`);
      }
      return Response.json(
        { ok: false, error_code: this.fault.status, description: this.fault.description ?? "Fault" },
        { status: this.fault.status },
      );
    }

    const bot = this.bots.get(token);
    if (!bot) {
      return Response.json({ ok: false, error_code: 401, description: "Unauthorized" }, { status: 401 });
    }

    if (method === "getMe") {
      return Response.json({
        ok: true,
        result: {
          id: bot.id,
          is_bot: true,
          first_name: bot.firstName ?? "Duck Bot",
          username: bot.username,
        },
      });
    }

    if (method === "setWebhook") {
      this.webhooks.set(token, {
        url: typeof body.url === "string" ? body.url : "",
        secretToken: typeof body.secret_token === "string" ? body.secret_token : undefined,
        allowedUpdates: Array.isArray(body.allowed_updates) ? (body.allowed_updates as string[]) : undefined,
        dropPendingUpdates: Boolean(body.drop_pending_updates),
      });
      return Response.json({ ok: true, result: true, description: "Webhook was set" });
    }

    if (method === "deleteWebhook") {
      this.webhooks.delete(token);
      return Response.json({ ok: true, result: true, description: "Webhook was deleted" });
    }

    if (method === "sendMessage") {
      const text = typeof body.text === "string" ? body.text : "";
      this.sent.push({
        token,
        chatId: body.chat_id as string | number,
        text,
      });
      return Response.json({
        ok: true,
        result: { message_id: this.sent.length, text },
      });
    }

    return Response.json({ ok: false, error_code: 404, description: "Method not found" }, { status: 404 });
  }

  transport(): typeof fetch {
    return ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      return this.handle(url, init);
    }) as typeof fetch;
  }
}
