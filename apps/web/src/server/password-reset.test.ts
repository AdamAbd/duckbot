import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { emailSenderFor } from "../../../../packages/harness/src/surfaces/email/config";
import { testD1 } from "./test-d1";

/** The real statements on `node:sqlite`. `reset-password.e2e.ts` runs the same flow in the Worker and a browser. */
const h = vi.hoisted(() => ({
  env: {} as Record<string, unknown>,
  logs: [] as string[],
  closed: [] as string[],
}));
vi.mock("./env", () => ({ env: h.env, isDevelopment: () => h.env["ENVIRONMENT"] === "development" }));
vi.mock("./bots", () => ({
  NotFoundError: class extends Error {},
  botStub: async (_user: string, id: string) => ({
    closeSessions: async (ids: string[]) => void h.closed.push(...ids.map((s) => `${id} ${s}`)),
  }),
}));
// The index of the harness needs the Workers runtime. The log is the real one.
vi.mock("@duckbot/harness", async () => ({
  ...(await import("../../../../packages/harness/src/observability/log")),
  RPC_ERROR: /^never$/,
  ModelKeyMissingError: class extends Error {},
  SkillSourceError: class extends Error {},
}));

const { d1, binding } = testD1();
h.env["DB"] = binding;
h.env["ENVIRONMENT"] = "development";

const { auth } = await import("./auth");
const { checkResetLink, requestReset, resetAvailable, saveNewPassword } = await import("./password-reset");
const { accountEmailSender } = await import("./account-email");
const { addPassword, changePassword, checkPassword } = await import("./password");
const { desktopExchange } = await import("./desktop-auth");
const { logOutDevices } = await import("./devices");
const { consentedClient, newTokenProblem } = await import("./agent-access");

interface Mail {
  from: { email: string; name: string };
  to: string;
  subject: string;
  text: string;
}
const HOUR = 3_600_000;
let mails: Mail[] = [];
let background: Promise<unknown>[] = [];
const count = (table: string, where = "1") =>
  (d1.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).get() as { n: number }).n;
const passwordOf = (user: string) =>
  (
    d1.prepare("SELECT password FROM account WHERE user_id = ? AND provider_id = 'credential'").get(user) as {
      password: string;
    }
  ).password;

const request = (method: string, body: unknown, { ip = "192.0.2.1", host = "duckbot.example" } = {}) =>
  new Request(`https://${host}/api/password-reset`, {
    method,
    headers: { "content-type": "application/json", "cf-connecting-ip": ip },
    body: JSON.stringify(body),
  });
const ask = (email: string, options?: { ip?: string; host?: string }) =>
  requestReset(request("POST", { email }, options), (work) => void background.push(work));
/** Asks for a link and reads it from the email. */
async function linkFor(email: string, options?: { ip?: string; host?: string }) {
  const answer = await ask(email, options);
  expect(answer.status).toBe(200);
  await Promise.all(background);
  const url = new URL(/https:\S+/.exec(mails.at(-1)!.text)![0]);
  return { url, token: new URLSearchParams(url.hash.slice(1)).get("token")! };
}
const save = (token: string, newPassword = "new-password", ip?: string) =>
  saveNewPassword(request("PUT", { token, newPassword }, { ip }));
const check = (token: string) => checkResetLink(request("POST", { token }));

let signInIp = "192.0.2.1";
const signIn = (email: string, password: string, ip = signInIp) =>
  auth.handler(
    new Request("https://duckbot.example/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": ip },
      body: JSON.stringify({ email, password }),
    }),
  );

beforeEach(async () => {
  for (const table of ["user", "verification"]) d1.exec(`DELETE FROM ${table}`);
  mails = [];
  background = [];
  h.logs = [];
  h.closed = [];
  for (const level of ["info", "warn", "error"] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => void h.logs.push(line.map(String).join(" ")));
  Object.assign(h.env, {
    ENVIRONMENT: "production",
    BETTER_AUTH_SECRET: "test-only-secret-0000000000000000",
    BETTER_AUTH_URL: "https://duckbot.example",
    ACCOUNT_EMAIL_FROM: "no-reply@mail.example",
    ACCOUNT_EMAIL: { send: async (mail: Mail) => (mails.push(mail), { messageId: "m" }) },
  });
  const { password } = await auth.$context;
  for (const n of [1, 2]) {
    d1.exec(`INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
      VALUES ('user_${n}', 'A', 'u${n}@example.com', 1, 1, 1);
      INSERT INTO bots (id, user_id, slug, name, role, created_at)
      VALUES ('bot_${n}', 'user_${n}', 'chief', 'Chief', 'chief-of-staff', 1)`);
    d1.prepare(
      "INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at) VALUES (?, ?, 'credential', ?, ?, 1, 1)",
    ).run(`p_${n}`, `user_${n}`, `user_${n}`, await password.hash("old-password"));
    for (const device of ["web", "phone"])
      d1.exec(`INSERT INTO session (id, token, user_id, expires_at, created_at, updated_at)
        VALUES ('s_${n}_${device}', 't_${n}_${device}', 'user_${n}', ${Date.now() + 24 * HOUR}, 1, 1)`);
  }
});

describe("reset link", () => {
  it("saves the new password one time and ends each session of this User only", async () => {
    const theirs = passwordOf("user_2");
    const { token } = await linkFor("U1@Example.com");
    expect((await check(token)).status).toBe(200);
    expect((await save(token)).status).toBe(200);
    expect(count("session", "user_id = 'user_1'")).toBe(0);
    expect(count("session", "user_id = 'user_2'")).toBe(2);
    // The open chats of these devices close too (#226).
    expect(h.closed.sort()).toEqual(["bot_1 s_1_phone", "bot_1 s_1_web"]);
    expect(passwordOf("user_2")).toBe(theirs);
    expect((await signIn("u1@example.com", "old-password")).status).toBe(401);
    expect((await signIn("u1@example.com", "new-password")).status).toBe(200);

    // A used link changes nothing: the new session stays.
    const saved = passwordOf("user_1");
    expect((await check(token)).status).toBe(410);
    expect((await save(token, "other-password")).status).toBe(410);
    expect(passwordOf("user_1")).toBe(saved);
    expect(count("session", "user_id = 'user_1'")).toBe(1);
  });

  it("accepts one of two requests at the same time", async () => {
    const { token } = await linkFor("u1@example.com");
    const answers = await Promise.all([save(token, "password-one"), save(token, "password-two")]);
    expect(answers.map((a) => a.status).sort((x, y) => x - y)).toEqual([200, 410]);
  });

  it("works for 1 hour", async () => {
    const { token } = await linkFor("u1@example.com");
    const before = passwordOf("user_1");
    const start = Date.now();
    vi.useFakeTimers({ toFake: ["Date"], now: start + HOUR - 60_000 });
    expect((await check(token)).status).toBe(200);
    vi.setSystemTime(start + HOUR + 60_000);
    expect((await check(token)).status).toBe(410);
    expect((await save(token)).status).toBe(410);
    vi.useRealTimers();
    expect(passwordOf("user_1")).toBe(before);
    expect(count("session")).toBe(4);
  });

  it("changes nothing when the transaction fails, and the link still works", async () => {
    const { token } = await linkFor("u1@example.com");
    const before = passwordOf("user_1");
    d1.exec("CREATE TRIGGER fail BEFORE DELETE ON session BEGIN SELECT RAISE(ABORT, 'no'); END");
    const failed = await save(token).finally(() => d1.exec("DROP TRIGGER fail"));
    expect(failed.status).toBe(500);
    expect(passwordOf("user_1")).toBe(before);
    expect(count("session")).toBe(4);
    expect((await save(token)).status).toBe(200);
  });

  it("ends all other links of the User after a reset, and after a password change in Settings", async () => {
    const first = await linkFor("u1@example.com");
    const second = await linkFor("u1@example.com");
    const other = await linkFor("u2@example.com");
    // A new link does not end an older one: a stranger who asks cannot stop the User.
    expect((await check(first.token)).status).toBe(200);
    expect((await save(second.token)).status).toBe(200);
    expect((await check(first.token)).status).toBe(410);
    expect((await check(other.token)).status).toBe(200);

    const me = { userId: "user_2", sessionId: "s_2_web" };
    const account = await checkPassword(me, "old-password");
    if (account instanceof Response) throw new Error("refused");
    await changePassword(me, account, "new-password", false);
    expect((await check(other.token)).status).toBe(410);
  });

  it("ends the links of a removed password when the User adds a new one", async () => {
    const { token } = await linkFor("u1@example.com");
    d1.exec("DELETE FROM account WHERE user_id = 'user_1'");
    const me = { userId: "user_1", sessionId: "s_1_web" };
    await addPassword(me, new Headers({ authorization: "Bearer t_1_web" }), "first-password");
    expect((await signIn("u1@example.com", "first-password")).status).toBe(200);
    expect((await check(token)).status).toBe(410);
  });

  it("ends the session of a sign-in that used the old password during the reset", async () => {
    d1.exec(`CREATE TRIGGER race AFTER INSERT ON session BEGIN
      UPDATE account SET password = 'changed' WHERE user_id = NEW.user_id; END`);
    const answer = await signIn("u1@example.com", "old-password").finally(() => d1.exec("DROP TRIGGER race"));
    expect(answer.status).toBe(401);
    expect(count("session", "user_id = 'user_1'")).toBe(2);
  });

  it("gives an app no session if the reset ended the session of the browser", async () => {
    h.env["KV"] = { get: async () => ({ token: "t_1_web" }), delete: async () => {} };
    expect((await desktopExchange("code")).status).toBe(200);
    expect(count("session", "user_id = 'user_1'")).toBe(3);
    d1.exec("CREATE TRIGGER race AFTER INSERT ON session BEGIN DELETE FROM session WHERE id = 's_1_web'; END");
    const answer = await desktopExchange("code").finally(() => d1.exec("DROP TRIGGER race"));
    expect(answer.status).toBe(401);
    expect(answer.headers.get("set-auth-token")).toBeNull();
    expect(count("session", "user_id = 'user_1'")).toBe(2);
  });

  it("has the address of the configuration, and D1 has no token", async () => {
    const { url, token } = await linkFor("u1@example.com", { host: "evil.example" });
    expect(url.origin + url.pathname + url.search).toBe("https://duckbot.example/reset-password");
    expect(token).toMatch(/^[\w-]{43}$/);
    expect(JSON.stringify(d1.prepare("SELECT * FROM verification").all())).not.toContain(token);
    expect(mails).toMatchObject([{ to: "u1@example.com", from: { email: "no-reply@mail.example" } }]);
  });

  it.each(["", "short", "x".repeat(129)])("refuses the password %j and keeps the link", async (password) => {
    const { token } = await linkFor("u1@example.com");
    expect((await save(token, password)).status).toBe(400);
    expect((await check(token)).status).toBe(200);
  });
});

describe("access of Coding Agents (#266)", () => {
  /** The User approved each agent at this second. */
  const APPROVED = 1_798_000_000;
  const TABLES = ["oauth_consent", "oauth_refresh_token", "oauth_access_token", "verification"];
  /** The rows of one User. A code has its User in the JSON. */
  const accessOf = (user: string) =>
    TABLES.map((table) => count(table, table === "verification" ? `id LIKE 'c-${user}-%'` : `user_id = '${user}'`));
  const token = (kind: "refresh" | "access", user: string, client: string) =>
    d1
      .prepare(`INSERT INTO oauth_${kind}_token (id, token, client_id, user_id, scopes) VALUES (?, ?, ?, ?, '[]')`)
      .run(`${user}-${client}`, `${kind}-${user}-${client}`, client, user);
  const consent = (user: string, client: string, at = APPROVED) =>
    d1
      .prepare("INSERT INTO oauth_consent (id, client_id, user_id, scopes, created_at) VALUES (?, ?, ?, '[]', ?)")
      .run(`${user}-${client}`, client, user, at * 1000);

  beforeEach(() => {
    d1.exec("DELETE FROM oauth_client");
    for (const client of ["claude", "codex"]) {
      d1.prepare("INSERT INTO oauth_client (id, client_id, name, redirect_uris) VALUES (?, ?, 'A', '[]')").run(
        client,
        client,
      );
      for (const user of ["user_1", "user_2"]) {
        consent(user, client);
        token("refresh", user, client);
        token("access", user, client);
        const code = { type: "authorization_code", query: { client_id: client }, userId: user };
        const id = `c-${user}-${client}`;
        d1.prepare(
          "INSERT INTO verification (id, identifier, value, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)",
        ).run(id, id, JSON.stringify(code), Date.now() + 600_000);
      }
    }
  });

  it("ends each consent, token and unused code of this User only", async () => {
    const link = await linkFor("u1@example.com");
    expect((await save(link.token)).status).toBe(200);
    expect(accessOf("user_1")).toEqual([0, 0, 0, 0]);
    expect(accessOf("user_2")).toEqual([2, 2, 2, 2]);
    // `/mcp` answers 401 without this client.
    expect(await consentedClient("user_1", "claude", APPROVED)).toBeNull();
    // The User connects the agent again. A used link does not end this access.
    consent("user_1", "claude", APPROVED + 60);
    expect((await save(link.token)).status).toBe(410);
    expect(await consentedClient("user_1", "claude", APPROVED + 60)).not.toBeNull();
    expect(await consentedClient("user_1", "claude", APPROVED)).toBeNull();
  });

  it("gives no token to an agent that asked for it during the reset", async () => {
    await save((await linkFor("u1@example.com")).token);
    // Better Auth read the old refresh token before the reset, and writes the next one after it.
    token("refresh", "user_1", "claude");
    const claims = Buffer.from(JSON.stringify({ sub: "user_1", azp: "claude", iat: APPROVED })).toString("base64url");
    expect(await newTokenProblem(`e30.${claims}.sig`)).toBe("invalid_grant");
    expect(accessOf("user_1")).toEqual([0, 0, 0, 0]);
  });

  it("changes nothing when the access cannot end, and the link still works", async () => {
    const link = await linkFor("u1@example.com");
    const before = passwordOf("user_1");
    d1.exec("CREATE TRIGGER fail BEFORE DELETE ON oauth_consent BEGIN SELECT RAISE(ABORT, 'no'); END");
    const failed = await save(link.token).finally(() => d1.exec("DROP TRIGGER fail"));
    expect(failed.status).toBe(500);
    expect(passwordOf("user_1")).toBe(before);
    expect(count("session", "user_id = 'user_1'")).toBe(2);
    expect(accessOf("user_1")).toEqual([2, 2, 2, 2]);
    expect((await save(link.token)).status).toBe(200);
    expect(accessOf("user_1")).toEqual([0, 0, 0, 0]);
  });

  it("keeps the access after `Log out all` and `Change password`", async () => {
    const me = { userId: "user_1", sessionId: "s_1_web" };
    await logOutDevices(me);
    expect(count("session", "user_id = 'user_1'")).toBe(1);
    const account = await checkPassword(me, "old-password");
    if (account instanceof Response) throw new Error("refused");
    expect(await changePassword(me, account, "new-password", true)).toBe(true);
    expect(accessOf("user_1")).toEqual([2, 2, 2, 2]);
  });

  it("tells the User in the email", async () => {
    await linkFor("u1@example.com");
    expect(mails[0]!.text).toContain("Coding Agents must connect again.");
  });
});

describe("who has an account", () => {
  it("answers before it looks for the account, with the same text", async () => {
    // The table of the Users does not answer.
    const prepare = binding.prepare;
    vi.spyOn(binding, "prepare").mockImplementation((query) => {
      const statement = prepare(query);
      const wait = () => new Promise<never>(() => {});
      return query.includes('from "user"')
        ? { ...statement, bind: () => ({ ...statement, raw: wait, all: wait }) }
        : statement;
    });
    const read = async (email: string) => {
      const answer = await ask(email);
      return { status: answer.status, body: await answer.text(), headers: [...answer.headers] };
    };
    const known = await read("u1@example.com");
    expect(known.status).toBe(200);
    expect(await read("nobody@example.com")).toEqual(known);
    expect(background).toHaveLength(2);
    vi.mocked(binding.prepare).mockRestore();
  });

  it("sends nothing without an account", async () => {
    await ask("nobody@example.com");
    await Promise.all(background);
    expect(mails).toEqual([]);
  });

  it("tells a User without a password in the email how to sign in, and makes no link", async () => {
    d1.exec("UPDATE account SET provider_id = 'google', password = NULL WHERE user_id = 'user_1'");
    expect(await (await ask("u1@example.com")).text()).toBe(await (await ask("nobody@example.com")).text());
    await Promise.all(background);
    expect(mails).toHaveLength(1);
    expect(mails[0]!.text).toContain("Google");
    expect(mails[0]!.text).not.toContain("token");
    expect(count("verification", "identifier LIKE 'password-reset:%'")).toBe(0);
  });

  it("answers in the same way for all without a sender", async () => {
    delete h.env["ACCOUNT_EMAIL"];
    expect(await resetAvailable().json()).toEqual({ available: false });
    const answers = await Promise.all(["u1@example.com", "nobody@example.com"].map((email) => ask(email)));
    expect(answers.map((a) => a.status)).toEqual([404, 404]);
    expect(await answers[0]!.text()).toBe(await answers[1]!.text());
    expect(background).toEqual([]);
  });
});

describe("limits", () => {
  it("limits the links for each email, also from many networks, with or without an account", async () => {
    for (const email of ["u1@example.com", "nobody@example.com"]) {
      const answers = [];
      for (let i = 0; i < 7; i++) answers.push((await ask(email, { ip: `198.51.100.${i}` })).status);
      expect(answers).toEqual([200, 200, 200, 200, 200, 429, 429]);
    }
    await Promise.all(background);
    expect(mails).toHaveLength(5);
  });

  it("limits the links for each network, and an IPv6 network is one", async () => {
    const answers = [];
    for (let i = 0; i < 21; i++)
      answers.push((await ask(`n${i}@example.com`, { ip: `2001:db8:1:2::${i + 1}` })).status);
    expect(answers.filter((s) => s === 200)).toHaveLength(20);
    expect((await ask("u1@example.com", { ip: "2001:db8:1:3::1" })).status).toBe(200);
  });

  it("limits wrong passwords of the sign-in form for one email and network, not on another network", async () => {
    const tries = await Promise.all(Array.from({ length: 12 }, () => signIn("U1@example.com", "wrong-password")));
    expect(tries.filter((r) => r.status === 401)).toHaveLength(10);
    const blocked = await signIn("u1@example.com", "old-password");
    expect(blocked.status).toBe(429);
    expect(((await blocked.json()) as { message: string }).message).toBe("Too many tries. Wait 15 minutes.");
    // A stranger cannot lock the User out.
    expect((await signIn("u1@example.com", "old-password", "203.0.113.9")).status).toBe(200);
    // An unknown email has the same limit, so the answer tells nothing.
    const unknown = await Promise.all(Array.from({ length: 11 }, () => signIn("nobody@example.com", "wrong-password")));
    expect(unknown.filter((r) => r.status === 429)).toHaveLength(1);
    // After a reset, the User can sign in from this network at once.
    const { token } = await linkFor("u1@example.com");
    expect((await save(token)).status).toBe(200);
    expect((await signIn("u1@example.com", "new-password")).status).toBe(200);
  });

  it("starts the count again after a correct password, and keeps the count of the network", async () => {
    for (let i = 0; i < 9; i++) await signIn("u1@example.com", "wrong-password");
    expect((await signIn("u1@example.com", "old-password")).status).toBe(200);
    expect((await signIn("u1@example.com", "wrong-password")).status).toBe(401);
    const network = d1.prepare("SELECT value FROM verification WHERE id LIKE 'sign-in-tries:network:%'").get();
    // The correct try does not count. The wrong ones stay, so an own account does not help to guess others.
    expect(network).toEqual({ value: "10" });
  });

  it("limits one network over many emails", async () => {
    signInIp = "203.0.113.50";
    await signIn("a@example.com", "wrong-password");
    d1.exec("UPDATE verification SET value = '100' WHERE id LIKE 'sign-in-tries:network:%'");
    expect((await signIn("b@example.com", "wrong-password")).status).toBe(429);
    signInIp = "192.0.2.1";
  });
});

describe("privacy and Bots", () => {
  it("logs no link, token or email, also when the email service fails", async () => {
    const { url, token } = await linkFor("u1@example.com");
    await save(token);
    h.env["ACCOUNT_EMAIL"] = {
      send: async (mail: Mail) => {
        throw Object.assign(new Error(`refused ${mail.to} ${mail.text}`), { code: "E_RECIPIENT_NOT_ALLOWED" });
      },
    };
    expect((await ask("u2@example.com")).status).toBe(200);
    await Promise.all(background);
    const logs = h.logs.join("\n");
    expect(logs).toContain("E_RECIPIENT_NOT_ALLOWED");
    for (const secret of [token, url.href, "u1@example.com", "u2@example.com", "@example"])
      expect(logs).not.toContain(secret);
  });

  it("keeps the sender away from Bots", async () => {
    // The email tool of a Bot, with each provider, never reads a value of the account sender.
    const read: string[] = [];
    for (const EMAIL_PROVIDER of ["cloudflare", "resend", "fake"]) {
      const env = new Proxy({ ...h.env, EMAIL_PROVIDER, EMAIL_DOMAIN: "bots.example" } as Record<string, unknown>, {
        get: (target, key: string) => (read.push(key), target[key]),
      });
      await emailSenderFor(env as never, async () => "key")().catch(() => null);
    }
    expect(read).toContain("EMAIL");
    expect(read.filter((key) => key.startsWith("ACCOUNT_EMAIL"))).toEqual([]);
    // No other code of Bots and tools knows the binding.
    const root = join(import.meta.dirname, "../../../../packages/harness/src");
    const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));
    expect(files.length).toBeGreaterThan(50);
    expect(files.filter((f) => readFileSync(join(root, f), "utf8").includes("ACCOUNT_EMAIL"))).toEqual([]);
  });

  it("uses the local sender only in development", () => {
    const local = { ACCOUNT_EMAIL_FROM: "a@b.test", ACCOUNT_EMAIL_FAKE_URL: "http://localhost:1" };
    expect(accountEmailSender({ ...local, ENVIRONMENT: "development" } as never)).not.toBeNull();
    expect(accountEmailSender({ ...local, ENVIRONMENT: "production" } as never)).toBeNull();
  });
});
