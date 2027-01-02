import { describe, expect, it } from "vite-plus/test";
import { TELEGRAM_LINK_TTL_MS, TELEGRAM_TOKEN_ERROR } from "@duckbot/domain";
import { openSecret, resolveMasterKey, sealSecret, type SealedSecret } from "../../permissions/vault-crypto";
import { FakeTelegramApi } from "./fake-telegram";
import { TelegramConnection, type StoredTelegram, type TelegramPort } from "./connection";

const VALID_TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";
const SECOND_TOKEN = "987654321:BBHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";

function setup(options?: { origin?: string; bots?: Array<{ id: string; role: string }>; now?: number }) {
  const master = resolveMasterKey({ ENVIRONMENT: "development" });
  const fake = new FakeTelegramApi([
    { token: VALID_TOKEN, id: 123456789, username: "my_duck_bot", firstName: "Chief of Staff" },
    { token: SECOND_TOKEN, id: 987654321, username: "other_duck_bot", firstName: "Other Bot" },
  ]);
  let now = options?.now ?? 1_700_000_000_000;
  let stored: StoredTelegram | undefined;
  // Simulate D1 unique constraints across Users: hook_id, telegram_bot_id, telegram_user_id.
  const d1 = new Map<
    string,
    { userId: string; hookId: string; telegramBotId: string; telegramUserId: string | null }
  >();
  const bots = options?.bots ?? [
    { id: "bot_cos", role: "chief-of-staff" },
    { id: "bot_code", role: "specialist" },
  ];

  function makeConnection(userId: string) {
    let userStored = userId === "user_1" ? stored : undefined;
    const read = async () => (userId === "user_1" ? stored : userStored);
    const write = async (state: StoredTelegram) => {
      if (userId === "user_1") stored = state;
      else userStored = state;
    };
    const clear = async () => {
      if (userId === "user_1") stored = undefined;
      else userStored = undefined;
    };
    const port: TelegramPort = {
      origin: options && "origin" in options ? options.origin : "https://duckbot.example.com",
      now: () => now,
      read,
      write,
      clear,
      seal: async (value, id) => sealSecret(await master, value, `telegram:${userId}:${id}`),
      open: async (sealed: SealedSecret, id) => openSecret(await master, sealed, `telegram:${userId}:${id}`),
      defaultBotId: async () => bots.find((b) => b.role === "chief-of-staff")?.id ?? bots[0]!.id,
      hasBot: async (botId) => bots.some((b) => b.id === botId),
      claimBot: async ({ hookId, telegramBotId }) => {
        for (const row of d1.values()) {
          if (row.userId !== userId && (row.telegramBotId === telegramBotId || row.hookId === hookId)) {
            return false;
          }
        }
        d1.set(userId, { userId, hookId, telegramBotId, telegramUserId: null });
        return true;
      },
      claimAccount: async ({ hookId, telegramUserId }) => {
        const mine = d1.get(userId);
        if (!mine || mine.hookId !== hookId) return false;
        for (const row of d1.values()) {
          if (row.userId !== userId && row.telegramUserId === telegramUserId) return false;
        }
        mine.telegramUserId = telegramUserId;
        return true;
      },
      releaseClaim: async () => {
        d1.delete(userId);
      },
      transport: fake.transport(),
    };
    return new TelegramConnection(port);
  }

  const conn = makeConnection("user_1");
  const encode = (obj: unknown) => new TextEncoder().encode(JSON.stringify(obj)).buffer as ArrayBuffer;

  return {
    conn,
    makeConnection,
    fake,
    d1,
    encode,
    getStored: () => stored,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe("TelegramConnection", () => {
  it("validates token format before calling Telegram and rejects bad format with exact message", async () => {
    const { conn, fake } = setup();
    await expect(conn.connect("not-a-valid-token/../../evil")).rejects.toThrow(TELEGRAM_TOKEN_ERROR);
    expect(fake.calls).toHaveLength(0);
  });

  it("shows exact message on 401 from Telegram and never leaks token in errors", async () => {
    const { conn, fake } = setup();
    const wrong = "111111111:WRONGTOKEN_1234567890123456789012345";
    await expect(conn.connect(wrong)).rejects.toThrow(TELEGRAM_TOKEN_ERROR);
    expect(fake.calls.map((c) => c.method)).toEqual(["getMe"]);
  });

  it("does not show wrong-token text or delete working connection on 429, 5xx, or network failure", async () => {
    const { conn, fake, getStored } = setup();
    const created = await conn.connect(VALID_TOKEN);
    expect(created.settings.status).toBe("waiting");
    const hookBefore = fake.webhooks.get(VALID_TOKEN);
    expect(hookBefore).toBeDefined();

    for (const fault of [
      { kind: "status" as const, status: 429 },
      { kind: "status" as const, status: 502 },
      { kind: "network" as const, message: "ECONNRESET" },
    ]) {
      fake.fault = fault;
      const err: unknown = await conn.connect(SECOND_TOKEN).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(Error);
      const message = (err as Error).message;
      expect(message).not.toBe(TELEGRAM_TOKEN_ERROR);
      expect(message).not.toContain(SECOND_TOKEN);
      expect(message).not.toContain(VALID_TOKEN);
      expect(getStored()?.botId).toBe("123456789");
    }
  });

  it("requires a public HTTPS origin before connecting", async () => {
    const { conn, fake } = setup({ origin: "http://localhost:3000" });
    const view = await conn.view();
    expect(view.publicUrlReady).toBe(false);
    await expect(conn.connect(VALID_TOKEN)).rejects.toThrow(/public HTTPS/i);
    expect(fake.calls).toHaveLength(0);
  });

  it("stores only sealed token and hashed link code, registers webhook without token and with minimal allowed_updates", async () => {
    const { conn, fake, getStored } = setup();
    const res = await conn.connect(VALID_TOKEN);
    expect(res.settings.status).toBe("waiting");
    expect(res.settings.botUsername).toBe("my_duck_bot");
    expect(res.linkUrl).toMatch(/^https:\/\/t\.me\/my_duck_bot\?start=[A-Za-z0-9_-]{22,64}$/);

    const code = new URL(res.linkUrl!).searchParams.get("start")!;
    const rawStored = JSON.stringify(getStored());
    expect(rawStored).not.toContain(VALID_TOKEN);
    expect(rawStored).not.toContain(code);

    const hook = fake.webhooks.get(VALID_TOKEN)!;
    expect(hook.url).toMatch(/^https:\/\/duckbot\.example\.com\/api\/webhooks\/telegram\/[0-9a-f-]{36}$/);
    expect(hook.url).not.toContain(VALID_TOKEN);
    expect(hook.secretToken).toMatch(/^[A-Za-z0-9_-]{32,256}$/);
    expect(hook.allowedUpdates).toEqual(["message"]);

    const secrets = await conn.secretValues();
    expect(secrets).toContain(VALID_TOKEN);
    expect(secrets).toContain(hook.secretToken!);
  });

  it("links account once via private /start <code>, rejects wrong secret header, group chats, expired and reused codes", async () => {
    const { conn, fake, getStored, encode, advance } = setup();
    const res = await conn.connect(VALID_TOKEN);
    const code = new URL(res.linkUrl!).searchParams.get("start")!;
    const hook = fake.webhooks.get(VALID_TOKEN)!;
    const hookId = getStored()!.hookId;

    // Wrong secret header is refused.
    const badSecret = await conn.receiveWebhook(
      hookId,
      "wrong-secret-token",
      encode({
        update_id: 1,
        message: { chat: { id: 42, type: "private" }, from: { id: 42 }, text: `/start ${code}` },
      }),
    );
    expect(badSecret).toBe(false);
    expect((await conn.view()).status).toBe("waiting");

    // Group chat cannot link.
    const groupOk = await conn.receiveWebhook(
      hookId,
      hook.secretToken!,
      encode({
        update_id: 2,
        message: { chat: { id: -100, type: "group" }, from: { id: 42, username: "alex" }, text: `/start ${code}` },
      }),
    );
    expect(groupOk).toBe(true);
    expect((await conn.view()).status).toBe("waiting");

    // Wrong code links nothing.
    await conn.receiveWebhook(
      hookId,
      hook.secretToken!,
      encode({
        update_id: 3,
        message: { chat: { id: 42, type: "private" }, from: { id: 42, username: "alex" }, text: "/start wrongcode123" },
      }),
    );
    expect((await conn.view()).status).toBe("waiting");

    // Concurrent /start with valid code: only one links, second changes nothing.
    const [r1, r2] = await Promise.all([
      conn.receiveWebhook(
        hookId,
        hook.secretToken!,
        encode({
          update_id: 4,
          message: {
            chat: { id: 42, type: "private" },
            from: { id: 42, username: "alex", first_name: "Alex" },
            text: `/start ${code}`,
          },
        }),
      ),
      conn.receiveWebhook(
        hookId,
        hook.secretToken!,
        encode({
          update_id: 5,
          message: {
            chat: { id: 99, type: "private" },
            from: { id: 99, username: "mallory", first_name: "Mallory" },
            text: `/start ${code}`,
          },
        }),
      ),
    ]);
    expect(r1).toBe(true);
    expect(r2).toBe(true);

    const view = await conn.view();
    expect(view.status).toBe("connected");
    expect(view.account?.username).toBe("alex");
    expect(view.account?.firstName).toBe("Alex");
    expect(view.answeringBotId).toBe("bot_cos");
    expect(view.sendApprovals).toBe(true);
    expect(view.sendFinishedWork).toBe(false);
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0]!.text).toBe("Hi Alex. You are connected. Write to me here as you do in Duck Bot.");

    // Expired code links nothing.
    await conn.disconnect();
    const res2 = await conn.connect(VALID_TOKEN);
    const code2 = new URL(res2.linkUrl!).searchParams.get("start")!;
    const hook2 = fake.webhooks.get(VALID_TOKEN)!;
    const hookId2 = getStored()!.hookId;
    advance(TELEGRAM_LINK_TTL_MS + 1000);
    await conn.receiveWebhook(
      hookId2,
      hook2.secretToken!,
      encode({
        update_id: 6,
        message: { chat: { id: 42, type: "private" }, from: { id: 42, username: "alex" }, text: `/start ${code2}` },
      }),
    );
    expect((await conn.view()).status).toBe("waiting");
  });

  it("enforces one bot token and one Telegram account per User without leaking another User", async () => {
    const { conn: user1, makeConnection, fake, encode } = setup();
    const user2 = makeConnection("user_2");

    const r1 = await user1.connect(VALID_TOKEN);
    // User 2 trying the same bot token is refused without mentioning another user.
    const err: unknown = await user2.connect(VALID_TOKEN).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).not.toMatch(/another user|other user|already taken/i);
    // User 1's webhook was not overwritten.
    const hook1 = fake.webhooks.get(VALID_TOKEN)!;
    expect(hook1).toBeDefined();

    // User 1 links Telegram account 42.
    const code1 = new URL(r1.linkUrl!).searchParams.get("start")!;
    const hookId1 = hook1.url.split("/").at(-1)!;
    await user1.receiveWebhook(
      hookId1,
      hook1.secretToken!,
      encode({
        update_id: 10,
        message: { chat: { id: 42, type: "private" }, from: { id: 42, username: "alex" }, text: `/start ${code1}` },
      }),
    );
    expect((await user1.view()).status).toBe("connected");

    // User 2 connects a different bot, then Telegram account 42 tries to link to User 2.
    const r2 = await user2.connect(SECOND_TOKEN);
    const code2 = new URL(r2.linkUrl!).searchParams.get("start")!;
    const hook2 = fake.webhooks.get(SECOND_TOKEN)!;
    const hookId2 = hook2.url.split("/").at(-1)!;
    await user2.receiveWebhook(
      hookId2,
      hook2.secretToken!,
      encode({
        update_id: 11,
        message: { chat: { id: 42, type: "private" }, from: { id: 42, username: "alex" }, text: `/start ${code2}` },
      }),
    );
    expect(await user2.view()).toMatchObject({ status: "waiting", linkExpiresAt: null });
    expect(fake.sent.at(-1)?.text).not.toMatch(/another user|other user/i);
  });

  it("updates answering Bot and switches, and falls back to Chief of Staff if answering Bot is deleted", async () => {
    const { conn, fake, encode } = setup();
    const res = await conn.connect(VALID_TOKEN);
    const code = new URL(res.linkUrl!).searchParams.get("start")!;
    const hook = fake.webhooks.get(VALID_TOKEN)!;
    await conn.receiveWebhook(
      hook.url.split("/").at(-1)!,
      hook.secretToken!,
      encode({
        update_id: 20,
        message: { chat: { id: 42, type: "private" }, from: { id: 42, username: "alex" }, text: `/start ${code}` },
      }),
    );

    const updated = await conn.update({ answeringBotId: "bot_code", sendApprovals: false, sendFinishedWork: true });
    expect(updated.answeringBotId).toBe("bot_code");
    expect(updated.sendApprovals).toBe(false);
    expect(updated.sendFinishedWork).toBe(true);

    await conn.onBotDeleted("bot_code", "bot_cos");
    expect((await conn.view()).answeringBotId).toBe("bot_cos");
  });

  it("disconnect removes webhook, token, and link; still clears local state if Telegram is unreachable", async () => {
    const { conn, fake, getStored, d1 } = setup();
    await conn.connect(VALID_TOKEN);
    expect(fake.webhooks.has(VALID_TOKEN)).toBe(true);

    const ok = await conn.disconnect();
    expect(ok.webhookRemoved).toBe(true);
    expect(ok.settings.status).toBe("disconnected");
    expect(fake.webhooks.has(VALID_TOKEN)).toBe(false);
    expect(getStored()).toBeUndefined();
    expect(d1.size).toBe(0);

    // Reconnect then disconnect while Telegram is down.
    await conn.connect(VALID_TOKEN);
    fake.fault = { kind: "network", methods: ["deleteWebhook"] };
    const partial = await conn.disconnect();
    expect(partial.webhookRemoved).toBe(false);
    expect(partial.settings.status).toBe("disconnected");
    expect(getStored()).toBeUndefined();
    expect(d1.size).toBe(0);
  });
});
