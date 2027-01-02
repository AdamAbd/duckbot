import { beforeEach, expect, it, vi } from "vite-plus/test";
import { testD1 } from "./test-d1";
import { sha256Hex } from "./hash";

const h = vi.hoisted(() => ({
  configure: vi.fn(),
  env: { OWNER_SETUP: "pending", BETTER_AUTH_URL: "http://localhost:3000" },
}));
vi.mock("./env", () => ({ env: h.env, isDevelopment: () => true }));
vi.mock("@duckbot/harness", () => ({ logEvent: vi.fn(), SESSION_HEADER: "session" }));
vi.mock("./bots", () => ({
  hubStub: async () => ({ setTimezone: vi.fn() }),
  botStub: async () => ({ configure: h.configure, closeSessions: vi.fn() }),
  leastUsedTint: () => "blue",
}));
const { d1, binding } = testD1();
Object.assign(h.env, { DB: binding });
const { ownerSetup } = await import("./owner-setup");
const origin = h.env.BETTER_AUTH_URL;
const code = "t".repeat(27);
const email = "owner@example.com";
const password = "example-test-password";
const now = 1800000000000;
async function issue(value: string) {
  d1.prepare(
    "INSERT INTO owner_setup VALUES(1,?,?,5,NULL) ON CONFLICT(id) DO UPDATE SET code_hash=excluded.code_hash,expires_at=excluded.expires_at,attempts_left=5",
  ).run(await sha256Hex(value), now / 1000 + 900);
}
beforeEach(async () => {
  d1.exec(
    "DELETE FROM verification; DELETE FROM user; DROP TABLE IF EXISTS owner_setup; CREATE TABLE owner_setup(id INTEGER PRIMARY KEY,code_hash TEXT,expires_at INTEGER,attempts_left INTEGER,used_at INTEGER)",
  );
  await issue(code);
});
function submit(value = code, time = now, reset = false, ip = "192.0.2.1") {
  return ownerSetup(
    new Request(origin + "/api/setup", {
      method: "POST",
      headers: { origin, "content-type": "application/json", "cf-connecting-ip": ip },
      body: JSON.stringify({ code: value, password, ...(reset ? {} : { email }) }),
    }),
    () => time,
  );
}
it("accepts a code once before the exact 15 minute boundary", async () => {
  expect((await submit(code, now + 900000)).status).toBe(410);
  const replies = await Promise.all([submit(code, now + 899999), submit(code, now + 899999)]);
  expect(replies.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 410]);
  expect((await submit()).status).toBe(410);
});

it("counts attempts across networks and a replacement invalidates the first code", async () => {
  for (let i = 1; i <= 5; i++)
    expect((await submit("wrong", now, false, "192.0.2." + i)).status).toBe(i === 5 ? 429 : 410);
  expect((await submit("wrong")).status).toBe(429);
  const next = "n".repeat(27);
  await issue(next);
  const replies = await Promise.all([submit(code), submit(next)]);
  expect(replies.map((r) => r.status)).toEqual([410, 200]);
});

it("accepts the correct code after a stranger used all attempts", async () => {
  for (let i = 1; i <= 7; i++) await submit("wrong", now, false, "192.0.2." + i);
  expect(d1.prepare("SELECT attempts_left FROM owner_setup").get()).toEqual({ attempts_left: 0 });
  expect((await submit()).status).toBe(200);
  await issue("replacement");
  for (let i = 1; i <= 5; i++) await submit("wrong", now, true);
  expect((await submit("replacement", now, true)).status).toBe(200);
});

const { auth } = await import("./auth");
async function signIn(pass: string) {
  return auth.handler(
    new Request(origin + "/api/auth/sign-in/email", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ email, password: pass }),
    }),
  );
}
it("changes only the password and ends existing sessions", async () => {
  expect((await submit()).status).toBe(200);
  const session = await signIn(password);
  expect(session.status).toBe(200);
  const headers = new Headers({ cookie: session.headers.get("set-cookie")! });
  const before = await auth.api.getSession({ headers });
  expect(before?.user.email).toBe(email);
  await issue("replacement");
  expect((await submit("replacement")).status).toBe(410);
  const request = new Request(origin + "/api/setup", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ code: "replacement", password: "new-password" }),
  });
  expect((await ownerSetup(request, () => now)).status).toBe(200);
  expect(await auth.api.getSession({ headers })).toBeNull();
  expect((await signIn(password)).ok).toBe(false);
  const next = await signIn("new-password");
  expect(await next.json()).toMatchObject({ user: { id: before?.user.id, email } });
});

it.each([
  "sign-up/email",
  "sign-in/social",
  "link-social",
  "callback/google",
  "callback/github",
  "sign-in/oauth2",
  "oauth2/link",
  "organization/accept-invitation",
  "device/code",
  "device/token",
  "device/approve",
  "sign-up/social",
  "link-account",
  "sign-in/anonymous",
  "set-password",
  "change-password",
  "reset-password",
  "change-email",
])("refuses %s before and after setup", async (path) => {
  const send = () =>
    auth.handler(
      new Request(origin + "/api/auth/" + path, {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({ name: "Other", email, password, provider: "google" }),
      }),
    );
  expect((await send()).ok).toBe(false);
  expect((await submit()).ok).toBe(true);
  expect((await send()).ok).toBe(false);
});

it("continues the same setup on sign-in after Bot initialization fails", async () => {
  h.configure.mockRejectedValueOnce(new Error("unavailable"));
  await expect(submit()).rejects.toThrow("unavailable");
  expect((await submit()).status).toBe(410);
  expect((await signIn(password)).status).toBe(200);
  expect(h.configure).toHaveBeenCalled();
});

it("rejects a cross-origin request without using the code", async () => {
  const reply = await ownerSetup(
    new Request(origin + "/api/setup", {
      method: "POST",
      headers: { origin: "https://other.example.com", "content-type": "application/json" },
      body: JSON.stringify({ email, code, password }),
    }),
    () => now,
  );
  expect(reply.status).toBe(403);
  const result = await submit();
  expect(result.status).toBe(200);
  expect(await result.text()).not.toContain(code);
});

it("rejects recovery with an ordinary session and no code", async () => {
  expect((await submit()).ok).toBe(true);
  const signedIn = await signIn(password);
  const cookie = signedIn.headers.get("set-cookie")!;
  const request = new Request(origin + "/api/setup", {
    method: "POST",
    headers: { origin, cookie, "content-type": "application/json" },
    body: JSON.stringify({ password: "replacement-password" }),
  });
  expect((await ownerSetup(request)).status).toBe(400);
  expect((await signIn(password)).status).toBe(200);
});

it("does not consume a code that replaces one already being checked", async () => {
  const request = new Request(origin + "/api/setup", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ email, password, code }),
  });
  const replacement = await sha256Hex("replacement");
  let checks = 0;
  const clock = () => {
    if (++checks === 2) d1.prepare("UPDATE owner_setup SET code_hash=?").run(replacement);
    return now;
  };
  expect((await ownerSetup(request, clock)).status).toBe(410);
  expect((await submit("replacement")).status).toBe(200);
});
