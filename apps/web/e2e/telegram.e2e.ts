import { mkdirSync } from "node:fs";
import type { Server } from "node:http";
import { join } from "node:path";
import { createApiClient, type ApiClient } from "@duckbot/data";
import { TELEGRAM_TOKEN_ERROR } from "@duckbot/domain";
import { FakeTelegramApi } from "../../../packages/harness/src/surfaces/telegram/fake-telegram";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { allocatePort, serveHandler, startServers, type Servers } from "./servers";

/**
 * M27-2 Connect a Telegram account: full browser flow with a local fake Telegram Bot API.
 * Set TELEGRAM_SHOTS=<dir> to capture 1440px and 390px light/dark comparison screenshots.
 */
const CHAT = "/chat/chief-of-staff";
const SHOTS = process.env["TELEGRAM_SHOTS"];
const SESSION = `telegram-e2e-${process.pid}`;
const email = `telegram-${crypto.randomUUID()}@example.test`;
const password = "password-e2e-1234";
const VALID_TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";

let servers: Servers;
let b: Browser;
let api: ApiClient;
let tgServer: Server;
const fakeTg = new FakeTelegramApi([
  { token: VALID_TOKEN, id: 123456789, username: "my_duck_bot", firstName: "Chief of Staff" },
]);

function captureAll(name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  for (const [vw, vh, tag] of [
    [1440, 900, "1440"],
    [390, 844, "390"],
  ] as const) {
    b.viewport(vw, vh);
    for (const theme of ["light", "dark"] as const) {
      b.js(
        `(document.documentElement.classList.toggle("dark", ${JSON.stringify(theme === "dark")}), document.documentElement.style.colorScheme = ${JSON.stringify(theme)}, true)`,
      );
      b.screenshot(join(SHOTS, `${name}-${tag}-${theme}.png`));
    }
  }
  b.viewport(1440, 900);
  b.js(
    `(document.documentElement.classList.remove("dark"), document.documentElement.style.colorScheme = "light", true)`,
  );
}

beforeAll(async () => {
  const tgPort = await allocatePort();
  tgServer = await serveHandler(async (req) => {
    const body = req.method === "POST" ? await req.text() : undefined;
    return fakeTg.handle(req.url, { method: req.method, body });
  }, tgPort);

  const webPort = await allocatePort();
  const emulatePort = await allocatePort();
  const fakePort = await allocatePort();
  servers = await startServers({
    webPort,
    emulatePort,
    fakePort,
    env: {
      TELEGRAM_API_URL: `http://localhost:${tgPort}`,
      PUBLIC_URL: "https://duckbot.e2e.test",
    },
  });
  b = openBrowser(SESSION);
  let token: string | null = null;
  api = createApiClient({
    baseUrl: servers.webUrl,
    auth: { kind: "bearer", getToken: () => token, onToken: (next) => void (token = next) },
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", servers.webUrl);
      return fetch(input, { ...init, headers });
    },
  });
  await api.signUpEmail({ name: "Alex Adams", email, password });
  const model = { vendor: "openai", model: "duckbot-echo" } as const;
  await api.setModelSlots({ main: { model, effort: "medium" }, background: null, backup: null });
  await api.saveSecret({
    name: "OPENAI_API_KEY",
    kind: "model-key",
    vendor: "openai",
    binding: { host: "api.openai.com", header: "authorization", scheme: "Bearer " },
    value: "sample-openai-key-0001",
  });
  await api.applyOnboarding({ action: "skip" });

  b.open(`${servers.webUrl}/sign-in`);
  b.waitText("Sign in to Duck Bot", 90_000);
  b.fill("input[type=email]", email);
  b.fill("input[type=password]", password);
  b.clickButton("Sign in");
  b.waitFor(`!location.pathname.startsWith("/sign-in")`, 60_000);
}, 180_000);

afterAll(() => {
  b?.close();
  servers?.stop();
  tgServer?.close();
});

/** Async wait that yields the Node event loop so the in-process fake Telegram server can answer. */
async function waitTextAsync(text: string, timeoutMs = 15_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (b.js<boolean>(`document.body.innerText.includes(${JSON.stringify(text)})`)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  const tail = b.js<string>("document.body.innerText.slice(-1500)");
  throw new Error(`Timed out waiting for text: ${text}\nPage text tail:\n${tail}`);
}

it("connects Telegram through privacy notice, token check, local QR link, and disconnect", async () => {
  b.open(`${servers.webUrl}${CHAT}?settings=notifications`);
  await waitTextAsync("Chat in other apps", 30_000);
  await waitTextAsync("Telegram", 15_000);
  captureAll("g88-other-places");

  // Step 1: Privacy notice (G89)
  b.clickButton("Connect");
  await waitTextAsync("Telegram can read what you write there.", 15_000);
  captureAll("g89-privacy");

  // Step 2: Token step (G90) and wrong token (G91)
  b.clickButton("Continue");
  await waitTextAsync("Make a Telegram bot", 15_000);
  captureAll("g90-token");

  b.fill("#telegram-bot-token", "111111111:WRONG_TOKEN_12345678901234567890");
  b.clickButton("Continue");
  await waitTextAsync(TELEGRAM_TOKEN_ERROR, 15_000);
  expect(b.js<string>(`document.getElementById("telegram-bot-token")?.value ?? ""`)).toBe(
    "111111111:WRONG_TOKEN_12345678901234567890",
  );
  captureAll("g91-wrong-token");

  // Step 3: Valid token -> local QR code (G92)
  b.fill("#telegram-bot-token", VALID_TOKEN);
  b.clickButton("Continue");
  await waitTextAsync("Open it on your phone", 15_000);
  await waitTextAsync("Waiting for Telegram…", 15_000);
  expect(b.js<boolean>(`!!document.querySelector('[data-slot="qr-code"] svg')`)).toBe(true);
  expect(b.js<string>(`document.body.innerText`)).not.toContain(VALID_TOKEN);
  captureAll("g92-link");

  // Extract registered webhook & link code from the fake Telegram API and the page.
  const hook = fakeTg.webhooks.get(VALID_TOKEN);
  expect(hook).toBeDefined();
  expect(hook!.url).toMatch(/^https:\/\/duckbot\.e2e\.test\/api\/webhooks\/telegram\/[0-9a-f-]{36}$/);
  expect(hook!.allowedUpdates).toEqual(["message"]);
  const hookId = hook!.url.split("/").at(-1)!;

  // Wrong secret header is refused with 401.
  const badRes = await fetch(`${servers.webUrl}/api/webhooks/telegram/${hookId}`, {
    method: "POST",
    headers: { "content-type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "wrong-secret" },
    body: JSON.stringify({ update_id: 1 }),
  });
  expect(badRes.status).toBe(401);

  const startCode = b.js<string>(`(() => {
    let opened = "";
    const orig = window.open;
    window.open = (u) => { opened = String(u); return null; };
    const btn = [...document.querySelectorAll("button")].find((x) => x.textContent?.trim() === "Open Telegram");
    btn?.click();
    window.open = orig;
    return opened ? new URL(opened).searchParams.get("start") ?? "" : "";
  })()`);
  expect(startCode).toMatch(/^[A-Za-z0-9_-]{22,64}$/);

  // Deliver private /start <code> webhook from Telegram.
  const okRes = await fetch(`${servers.webUrl}/api/webhooks/telegram/${hookId}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Telegram-Bot-Api-Secret-Token": hook!.secretToken!,
    },
    body: JSON.stringify({
      update_id: 2,
      message: {
        chat: { id: 4242, type: "private" },
        from: { id: 4242, username: "alex", first_name: "Alex" },
        text: `/start ${startCode}`,
      },
    }),
  });
  expect(okRes.status).toBe(200);
  expect(fakeTg.sent.at(-1)?.text).toBe("Hi Alex. You are connected. Write to me here as you do in Duck Bot.");

  // Step 4: Page updates by itself to G93 Connected!
  await waitTextAsync("@alex", 15_000);
  await waitTextAsync("Connected today", 15_000);
  await waitTextAsync("Bot that answers", 15_000);
  captureAll("g93-connected");

  // Step 5: Disconnect asks first, removes webhook, returns to Notifications.
  b.clickButton("Disconnect");
  await waitTextAsync("Disconnect Telegram?", 15_000);
  b.js(
    `([...document.querySelectorAll('[role="alertdialog"] button, [role="dialog"] button')].filter((x) => x.textContent?.trim() === "Disconnect").at(-1)?.click(), true)`,
  );
  await waitTextAsync("Chat in other apps", 15_000);
  const untilGone = Date.now() + 15_000;
  while (Date.now() < untilGone && b.js<boolean>(`document.body.innerText.includes("Disconnect Telegram?")`)) {
    await new Promise((r) => setTimeout(r, 150));
  }
  expect(fakeTg.webhooks.has(VALID_TOKEN)).toBe(false);
}, 120_000);
