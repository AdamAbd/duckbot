import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createApiClient, type ApiClient } from "@duckbot/data";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { approveAgent, connectAgent, mcpStatusOf, refreshAgent } from "./p2b-mcp-client";
import { startServers, type Servers } from "./servers";

/**
 * A lost password (#218) in the real Worker, D1 and a browser. A local server gets the emails. `password-reset.test.ts`
 * has the limits and the failures.
 */
const SHOTS = process.env["RESET_SHOTS"] ?? join(homedir(), ".cache/duckbot/proof/reset-password");
const MAIL_PORT = 4384;
const EMAIL = `reset-${crypto.randomUUID()}@example.test`;
const OLD = "password-e2e-old";
const NEW = "password-e2e-new";
const mails: { to: string; text: string; from: { email: string } }[] = [];
const tokens: string[] = [];
let servers: Servers;
let b: Browser;
/** Another device with its own session. */
let phone: ApiClient;
let phoneToken: string | null = null;

const HEADING = `document.querySelector("h1")?.textContent`;
const waitHeading = (text: string) => b.waitFor(`${HEADING} === ${JSON.stringify(text)}`);
const shot = (name: string) => b.screenshot(join(SHOTS, `${name}.png`));

async function linkFrom(count: number) {
  await expect.poll(() => mails.length, { timeout: 15_000 }).toBe(count);
  const url = new URL(/http:\S+/.exec(mails.at(-1)!.text)![0]);
  const token = new URLSearchParams(url.hash.slice(1)).get("token")!;
  tokens.push(token);
  return { url, token };
}
const put = (token: string, newPassword: string) =>
  fetch(`${servers.webUrl}/api/password-reset`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token, newPassword }),
  });

beforeAll(async () => {
  mkdirSync(SHOTS, { recursive: true });
  servers = await startServers({
    webPort: 3184,
    emulatePort: 4184,
    fakePort: 4284,
    env: { ACCOUNT_EMAIL_FROM: "no-reply@duckbot.test", ACCOUNT_EMAIL_FAKE_URL: `http://localhost:${MAIL_PORT}` },
    extraServers: [
      {
        port: MAIL_PORT,
        handle: async (request) => {
          mails.push((await request.json()) as (typeof mails)[number]);
          return new Response("ok");
        },
      },
    ],
  });
  phone = createApiClient({
    baseUrl: servers.webUrl,
    auth: { kind: "bearer", getToken: () => phoneToken, onToken: (t) => void (phoneToken = t) },
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", servers.webUrl);
      return fetch(input, { ...init, headers });
    },
  });
  await phone.signUpEmail({ name: "Alex Adams", email: EMAIL, password: OLD });
  b = openBrowser(`reset-password-${process.pid}`);
});
afterAll(() => {
  b?.close();
  servers?.stop();
});

it("sends a link, saves the new password, and ends all sessions", async () => {
  b.open(`${servers.webUrl}/sign-in`);
  b.waitText("Forgot password?");
  shot("k1-sign-in");
  b.clickButton("Forgot password?");
  waitHeading("Reset your password");
  shot("k5-reset");
  b.fill("input[name=email]", EMAIL);
  b.clickButton("Send link");
  waitHeading("Check your email");
  b.waitText(`If ${EMAIL} has an account, the link is there.`);
  shot("k6-check-email");
  const { url, token } = await linkFrom(1);
  expect(mails[0]).toMatchObject({ to: EMAIL, from: { email: "no-reply@duckbot.test" } });
  expect(url.origin + url.pathname + url.search).toBe(`${servers.webUrl}/reset-password`);

  // The same tab: only the part after `#` changes, so the page does not load again.
  b.js(`(location.assign(${JSON.stringify(url.href)}), true)`);
  waitHeading("Choose a new password");
  b.waitFor(`location.href === ${JSON.stringify(`${servers.webUrl}/reset-password`)}`);

  // A new load, as from an email app.
  b.open("about:blank");
  b.open(url.href);
  waitHeading("Choose a new password");
  b.waitText("Coding Agents must connect again.");
  b.waitFor(`location.href === ${JSON.stringify(`${servers.webUrl}/reset-password`)}`);
  shot("k7-new-password");
  // No request goes to a different site, and no address has the token.
  const requests = b.js<string[]>(`performance.getEntriesByType("resource").map((r) => r.name)`);
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.filter((r) => !r.startsWith(servers.webUrl) && !r.startsWith("data:"))).toEqual([]);
  expect(requests.filter((r) => r.includes(token))).toEqual([]);
  const page = await fetch(`${servers.webUrl}/reset-password`);
  expect(page.headers.get("referrer-policy")).toBe("no-referrer");

  expect((await phone.me()).user.email).toBe(EMAIL);
  b.fill("input[name=password]", NEW);
  b.clickButton("Save password");
  waitHeading("Sign in to Duck Bot");
  b.waitText("Password saved");
  await expect(phone.me()).rejects.toMatchObject({ status: 401 });
  await expect(phone.signInEmail({ email: EMAIL, password: OLD })).rejects.toMatchObject({ status: 401 });

  b.fill("input[name=email]", EMAIL);
  b.fill("input[name=password]", NEW);
  b.clickButton("Sign in");
  b.waitFor(`location.pathname.startsWith("/chat")`);

  // A used link. The User is signed in here, and stays signed in.
  b.open("about:blank");
  b.open(url.href);
  waitHeading("This link has expired");
  shot("k8-expired");
  await phone.signInEmail({ email: EMAIL, password: NEW });
  expect((await phone.me()).user.email).toBe(EMAIL);
});

it("accepts one of two requests at the same time", async () => {
  await phone.requestPasswordReset(EMAIL);
  const { token } = await linkFrom(2);
  const answers = await Promise.all([put(token, "password-one-1"), put(token, "password-two-2")]);
  expect(answers.map((a) => a.status).sort((x, y) => x - y)).toEqual([200, 410]);
  const saved = answers[0]!.status === 200 ? "password-one-1" : "password-two-2";
  await phone.signInEmail({ email: EMAIL, password: saved });
});

it("shows the same page for an email without an account, also on a phone", async () => {
  const unknown = "nobody@example.test";
  b.open(`${servers.webUrl}/reset-password`);
  b.resize(390, 844);
  waitHeading("Reset your password");
  shot("mobile-reset");
  b.fill("input[name=email]", unknown);
  b.clickButton("Send link");
  waitHeading("Check your email");
  b.waitText(`If ${unknown} has an account, the link is there. It works for 1 hour.`);
  shot("mobile-check-email");
  // The next email is for the known account, so none went out before it.
  await phone.requestPasswordReset(EMAIL);
  await linkFrom(3);
  expect(mails.map((m) => m.to)).toEqual([EMAIL, EMAIL, EMAIL]);
});

it("ends the access of a Coding Agent, and `Log out all` does not (#266)", async () => {
  const connect = () =>
    connectAgent({
      mcpUrl: `${servers.webUrl}/mcp`,
      name: "Release Agent",
      scope: "tasks:read offline_access",
      authorize: (url) => approveAgent({ webUrl: servers.webUrl, api: phone, token: phoneToken! }, url),
    });
  const agent = await connect();
  await phone.logOutOtherDevices();
  const next = await refreshAgent(servers.webUrl, agent, agent.provider.saved!.refresh_token!);
  expect(next.status).toBe(200);
  const accessToken = next.body["access_token"]!;
  expect(await mcpStatusOf(servers.webUrl, accessToken)).toBe(200);

  await phone.requestPasswordReset(EMAIL);
  const { token } = await linkFrom(4);
  expect((await put(token, "password-three-3")).status).toBe(200);
  expect(await mcpStatusOf(servers.webUrl, accessToken)).toBe(401);
  expect(await refreshAgent(servers.webUrl, agent, next.body["refresh_token"]!)).toMatchObject({
    status: 400,
    body: { error: "invalid_grant" },
  });
  await agent.close().catch(() => undefined);

  await phone.signInEmail({ email: EMAIL, password: "password-three-3" });
  expect(await phone.listAgents()).toEqual([]);
  const again = await connect();
  expect((await again.call("list_tasks")).isError).toBe(false);
  expect((await phone.listAgents()).map((a) => a.name)).toEqual(["Release Agent"]);
  await again.close().catch(() => undefined);
});

it("logs no token and no email", () => {
  const logs = servers.logs();
  expect(logs).toContain("auth.password_reset");
  for (const secret of [...tokens, EMAIL, "nobody@example.test"]) expect(logs.includes(secret)).toBe(false);
});
