import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ACCOUNT_STOPPED, createApiClient, type ApiClient, type ApiError } from "@duckbot/data";
import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * `Delete account` (#231) and `Keep account` (#236) in the real Worker, the real Durable Objects, D1 and a browser. A local server gets the email.
 * `account-deletion.test.ts` in the harness and in `src/server` has the failures and each entry point.
 */
const SHOTS = process.env["DELETE_ACCOUNT_SHOTS"] ?? join(homedir(), ".cache/duckbot/proof/delete-account");
const MAIL_PORT = 4394;
const BOT = "chief-of-staff";
const EMAIL = `delete-${crypto.randomUUID()}@example.test`;
const PASSWORD = "password-e2e-1";
const mails: { to: string; subject: string; text: string }[] = [];
let servers: Servers;
let b: Browser;
/** Another device with its own session. */
let phone: ApiClient;
let token: string | null = null;
let file: Awaited<ReturnType<ApiClient["getDataDownload"]>>;

const shot = (name: string) => b.screenshot(join(SHOTS, `${name}.png`));
const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" }).format(Date.now() + 7 * 86_400_000);
const signIn = () => {
  b.fill("input[name=email]", EMAIL);
  b.fill("input[name=password]", PASSWORD);
  b.clickButton("Sign in");
};

beforeAll(async () => {
  mkdirSync(SHOTS, { recursive: true });
  servers = await startServers({
    webPort: 3194,
    emulatePort: 4194,
    fakePort: 4294,
    env: {
      ACCOUNT_DELETION: "on",
      ACCOUNT_EMAIL_FROM: "no-reply@duckbot.test",
      ACCOUNT_EMAIL_FAKE_URL: `http://localhost:${MAIL_PORT}`,
    },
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
    auth: { kind: "bearer", getToken: () => token, onToken: (t) => void (token = t) },
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", servers.webUrl);
      return fetch(input, { ...init, headers });
    },
  });
  await phone.signUpEmail({ name: "Alex Adams", email: EMAIL, password: PASSWORD });
  await phone.addLongTerm(BOT, "The User likes ducks.");
  await phone.createTask({ bot: BOT, title: "Water the plants" });
  await phone.startDataDownload();
  file = await vi.waitFor(
    async () => {
      const download = await phone.getDataDownload();
      if (download.status !== "ready") throw new Error(`The data download is ${download.status}.`);
      return download;
    },
    { timeout: 30_000, interval: 500 },
  );
  b = openBrowser(`delete-account-${process.pid}`);
  b.open(`${servers.webUrl}/sign-in`);
  signIn();
  b.waitFor(`location.pathname.startsWith("/chat")`);
});
afterAll(() => {
  b?.close();
  servers?.stop();
});

it("asks two times, refuses a wrong email, and changes nothing before the last click", async () => {
  b.open(`${servers.webUrl}/chat/${BOT}?settings=account`);
  b.waitText("Removes all your Bots and data");
  shot("account");
  b.js(`[...document.querySelectorAll("button")].find((x) => x.textContent.startsWith("Delete account")).click()`);
  b.waitText("1 Bot with its chats and Memory");
  shot("g64-step-1");
  // The first chat, behind the dialog, also has this button.
  b.clickButton("Continue", { last: true });
  b.waitText(`Delete on ${DATE}?`);
  shot("g65-step-2");
  b.fill("#delete-account-email", "other@example.test");
  b.clickButton("Delete account", { last: true });
  b.waitText("This is not the email of your account.");
  shot("g65-wrong-email");
  expect((await phone.me()).user.email).toBe(EMAIL);
  expect(mails).toEqual([]);
});

it("stops the account at once, logs out all devices, and sends one email with the date", async () => {
  b.fill("#delete-account-email", EMAIL.toUpperCase());
  b.clickButton("Delete account", { last: true });
  b.waitFor(`location.pathname === "/sign-in"`);
  b.waitText(`Deletion is set for ${DATE}`);
  b.waitText("Sign in before then to keep it.");
  shot("k13-sign-in");
  await expect(phone.me()).rejects.toMatchObject({ status: 401 });
  await expect.poll(() => mails.length, { timeout: 15_000 }).toBe(1);
  expect(mails[0]).toMatchObject({ to: EMAIL });
  expect(mails[0]!.text).toContain(`${servers.webUrl}/sign-in`);
});

it("a User who signs in again sees only `Keep your account?` on each page, and `Log out` changes nothing", async () => {
  b.js(`(localStorage.clear(), true)`);
  b.open(`${servers.webUrl}/sign-in`);
  b.waitText("Sign in to Duck Bot");
  signIn();
  b.waitText("Keep your account?");
  b.waitText(`Duck Bot deletes it on ${DATE}.`);
  shot("k14-keep");
  await phone.signInEmail({ email: EMAIL, password: PASSWORD });
  const { finalDate } = await phone.me().then(
    () => ({ finalDate: "" }),
    (error: ApiError) => ({ finalDate: error.details.finalDate }),
  );
  expect(Date.parse(finalDate!)).toBeGreaterThan(Date.now());
  for (const path of [
    `/chat/${BOT}`,
    "/desk",
    "/keep-account",
    "/sign-in",
    "/reset-password",
    "/chat?settings=account",
  ]) {
    b.open(`${servers.webUrl}${path}`);
    b.waitText("Keep your account?");
    expect(b.js(`[...document.querySelectorAll("button")].map((x) => x.textContent)`)).toEqual([
      "Keep account",
      "Log out",
    ]);
  }
  b.viewport(390, 844);
  b.open(`${servers.webUrl}/desk`);
  b.waitText("Keep your account?");
  shot("k15-phone");
  b.viewport(1440, 900);
  b.open(`${servers.webUrl}/desk`);
  b.waitText("Keep your account?");
  b.clickButton("Log out");
  b.waitText("Sign in to Duck Bot");

  for (const request of [
    () => phone.me(),
    () => phone.listMessages(BOT),
    () => phone.getDataDownload(),
    () => phone.listSecrets(),
  ])
    // `Log out` in the browser did not move the date.
    await expect(request()).rejects.toMatchObject({
      status: 403,
      details: { reason: ACCOUNT_STOPPED, finalDate },
    });
  expect(mails).toHaveLength(1);
});

it("`Keep account` opens the page of the address with all data, and the Bots work again", async () => {
  b.open(`${servers.webUrl}/chat/${BOT}`);
  b.waitText("Sign in to Duck Bot");
  signIn();
  b.waitText("Keep your account?");
  b.clickButton("Keep account");
  b.waitFor(`location.pathname === "/chat/${BOT}" && !!document.querySelector("[contenteditable=true]")`);
  shot("k14-kept");
  b.open(`${servers.webUrl}/tasks`);
  b.waitText("Water the plants");

  // The session of the phone, from the 7 days, works too.
  expect((await phone.me()).user.email).toBe(EMAIL);
  expect((await phone.getBotSettings(BOT)).paused).toBe(false);
  expect(JSON.stringify(await phone.listLongTerm(BOT))).toContain("The User likes ducks.");
  expect(await phone.getDataDownload()).toEqual(file);
  await phone.keepAccount();
  expect(mails).toHaveLength(1);
});
