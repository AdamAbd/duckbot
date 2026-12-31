import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createApiClient, type ApiClient } from "@duckbot/data";
import WebSocket from "ws";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { WINDOW } from "./measure/data";
import { openChrome } from "./measure/surface";
import { until } from "./measure/tasks";
import { startServers, type Servers } from "./servers";

/**
 * `Where you're logged in` (#226) in the real Worker, D1, the real Durable Objects and two browsers.
 * `devices.test.ts` has the other ways to end a session.
 */
const SHOTS = process.env["DEVICES_SHOTS"] ?? join(homedir(), ".cache/duckbot/proof/devices");
const BOT = "chief-of-staff";
const EMAIL = `devices-${crypto.randomUUID()}@example.test`;
const PASSWORD = "password-e2e-1";
let servers: Servers;
/** The browser of the User, and a second one that the User logs out. */
let mine: Browser;
let other: Browser;
let phone: ApiClient;
let phoneToken: string | null = null;
/** Also after its log out. */
let lastToken = "";

const DEVICES = `/chat/${BOT}?settings=account&show=devices`;
const signIn = (b: Browser) => {
  b.open(`${servers.webUrl}/sign-in`);
  b.fill("input[name=email]", EMAIL);
  b.fill("input[name=password]", PASSWORD);
  b.clickButton("Sign in");
  b.waitFor(`location.pathname.startsWith("/chat")`);
};
/** Opens the chat socket of the phone. The result is its close code. */
async function openPhoneSocket() {
  const { ticket } = await phone.wsTicket(BOT);
  const socket = new WebSocket(phone.chatSocketUrl(BOT, ticket));
  const closed = new Promise<number>((resolve) => socket.on("close", (code) => resolve(code)));
  await new Promise<void>((resolve, reject) => {
    socket.on("open", () => resolve());
    socket.on("error", reject);
  });
  return { socket, closed };
}

beforeAll(async () => {
  mkdirSync(SHOTS, { recursive: true });
  servers = await startServers({ webPort: 3186, emulatePort: 4186, fakePort: 4286 });
  phone = createApiClient({
    baseUrl: servers.webUrl,
    auth: {
      kind: "bearer",
      getToken: () => phoneToken,
      onToken: (t) => {
        phoneToken = t;
        if (t) lastToken = t;
      },
    },
    // The headers of the Android app.
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("expo-origin", "duckbot://");
      headers.set("user-agent", "okhttp/4.12.0");
      return fetch(input, { ...init, headers });
    },
  });
  await phone.signUpEmail({ name: "Alex Adams", email: EMAIL, password: PASSWORD });
  await phone.setModelSlots({
    main: { model: { vendor: "openai", model: "duckbot-echo" }, effort: "medium" },
    background: null,
    backup: null,
  });
  mine = openBrowser(`devices-mine-${process.pid}`);
  other = openBrowser(`devices-other-${process.pid}`);
});
afterAll(() => {
  mine?.close();
  other?.close();
  servers?.stop();
});

it("logs out one phone, closes its chat, and its Run continues", async () => {
  // Before the app says its name.
  expect(await phone.listDevices()).toMatchObject([{ name: "Android phone", app: "android", current: true }]);
  await phone.nameDevice({ app: "android", name: "Pixel 9\n" });
  signIn(mine);
  mine.open(`${servers.webUrl}/chat/${BOT}?settings=account`);
  mine.waitText("This device and 1 more");
  mine.open(`${servers.webUrl}${DEVICES}`);
  mine.waitText("Android app · Just now");
  mine.waitText("Chrome on Linux");
  const page = mine.js<string>("document.documentElement.outerHTML");
  expect(page).not.toContain(phoneToken!.split(".")[0]);

  const { socket, closed } = await openPhoneSocket();
  const runId = `run_${crypto.randomUUID()}`;
  const id = crypto.randomUUID();
  const text = "/slowstep 8";
  socket.send(
    JSON.stringify({
      threadId: "main",
      runId,
      messages: [{ id, role: "user", content: text, parts: [{ type: "text", content: text }] }],
      tools: [],
      context: [],
      state: {},
      forwardedProps: {},
    }),
  );
  const status = () =>
    mine.js<string | undefined>(
      `(await (await fetch("/api/bots/${BOT}/turns")).json()).find((t) => t.runId === ${JSON.stringify(runId)})?.status`,
    );
  await expect.poll(status, { timeout: 15_000 }).toBe("working");
  mine.clickButton("Log out Pixel 9");
  expect(await closed).toBe(4401);
  expect(status()).toBe("working");
  await expect(phone.me()).rejects.toMatchObject({ status: 401 });
  await expect(phone.wsTicket(BOT)).rejects.toMatchObject({ status: 401 });
  mine.waitText("You are not logged in on another device.");
  await expect.poll(status, { timeout: 30_000 }).toBe("done");
});

it("shows the sign-in page on the other browser after `Log out all`, without a click there", async () => {
  await phone.signInEmail({ email: EMAIL, password: PASSWORD });
  await phone.nameDevice({ app: "android", name: "Pixel 9" });
  signIn(other);
  other.waitFor(`!!document.querySelector('[contenteditable="true"]')`);
  const { closed } = await openPhoneSocket();

  mine.open(`${servers.webUrl}${DEVICES}`);
  mine.waitText("Pixel 9");
  mine.waitText("Log out all");
  mine.screenshot(join(SHOTS, "devices.png"));
  mine.resize(390, 844);
  mine.screenshot(join(SHOTS, "devices-mobile.png"));
  mine.resize(1440, 900);
  mine.clickButton("Log out all");
  mine.waitText("Log out 2 devices?");
  mine.screenshot(join(SHOTS, "log-out-all.png"));
  mine.clickButton("Log out", { last: true });
  mine.waitText("You are not logged in on another device.");

  other.waitFor(`location.pathname === "/sign-in"`);
  other.waitText("Sign in to Duck Bot");
  expect(await closed).toBe(4401);
  await expect(phone.me()).rejects.toMatchObject({ status: 401 });
  // This device stays.
  mine.open(`${servers.webUrl}/chat/${BOT}`);
  mine.waitFor(`!!document.querySelector('[contenteditable="true"]')`);
});

it("turns a phone off and on from Settings > Notifications, and a log out removes it there (#232)", async () => {
  await phone.signInEmail({ email: EMAIL, password: PASSWORD });
  await phone.nameDevice({ app: "android", name: "Pixel 9" });
  const token = "fcm-token-0123456789abcdef";
  const save = () => phone.registerDevice({ platform: "android", token });
  expect(await save()).toEqual({ ok: true, enabled: true });
  const state = async () => (await phone.listNotificationDevices()).find((d) => d.name === "Pixel 9")?.state;
  const pixel = `document.querySelector('[role="switch"][aria-label="Pixel 9"]')`;
  mine.open(`${servers.webUrl}/chat/${BOT}?settings=notifications`);
  mine.waitFor(`${pixel}?.getAttribute("aria-checked") === "true"`);
  mine.waitText("Android app");
  expect(mine.js<string>("document.documentElement.outerHTML")).not.toContain(token);
  mine.screenshot(join(SHOTS, "notification-devices.png"));

  mine.js(`(${pixel}.click(), true)`);
  await expect.poll(state, { timeout: 15_000 }).toBe("off");
  // The app starts again.
  expect(await save()).toEqual({ ok: true, enabled: false });
  mine.waitFor(`${pixel}?.getAttribute("aria-checked") === "false" && !${pixel}.disabled`);
  mine.resize(390, 844);
  mine.screenshot(join(SHOTS, "notification-devices-mobile.png"));
  mine.resize(1440, 900);
  mine.waitFor(`!!${pixel}`);
  mine.js(`(${pixel}.click(), true)`);
  await expect.poll(state, { timeout: 15_000 }).toBe("on");

  await phone.signOut();
  mine.open(`${servers.webUrl}/chat/${BOT}?settings=notifications`);
  // This browser and the quiet hours.
  mine.waitFor(`!${pixel} && document.querySelectorAll('[role="switch"]').length === 2`);
  expect(
    mine.js<unknown[]>(`(await (await fetch("/api/notifications/devices")).json()).filter((d) => !d.current)`),
  ).toEqual([]);
  expect(servers.logs()).not.toContain(token);
});

it("logs no token and no session ID", () => {
  const logs = servers.logs();
  expect(logs).toContain("auth.devices_logged_out");
  expect(lastToken).not.toBe("");
  expect(logs).not.toContain(lastToken.split(".")[0]);
  expect(logs).not.toContain("sessionId");
});

it("counts only Desktop until the User opens the web app, then lets the browser log out alone", async () => {
  // Simulate the OS handoff before the confirmation page removes the fragment from history.
  const browser = await openChrome(
    servers.webUrl,
    WINDOW,
    `if (location.pathname === "/desktop/signed-in") window.testCallback = location.hash;`,
  );
  let token: string | null = null;
  const desktop = createApiClient({
    baseUrl: servers.webUrl,
    auth: { kind: "bearer", getToken: () => token, onToken: (t) => void (token = t) },
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", "tauri://localhost");
      return fetch(input, { ...init, headers });
    },
  });
  try {
    const state = crypto.randomUUID();
    await browser.go(`/api/auth/desktop/start?provider=fake&surface=desktop&state=${state}`);
    await until(browser, 'document.body.innerText.includes("Open Duck Bot") && !location.hash');
    const callback = new URLSearchParams(await browser.js<string>("window.testCallback.slice(1)"));
    expect(callback.get("state")).toBe(state);
    await desktop.desktopExchange(callback.get("code")!);
    await desktop.nameDevice({ app: "desktop", name: "Linux" });
    const oneDesktop = [{ name: "Linux", app: "desktop", current: true }];
    expect(await desktop.listDevices()).toMatchObject(oneDesktop);

    await browser.go(DEVICES);
    await until(browser, "!!document.querySelector('button[aria-label=\"Log out Linux\"]')");
    expect(await desktop.listDevices()).toMatchObject([...oneDesktop, { app: "web", current: false }]);
    await browser.js(`document.querySelector('button[aria-label="Log out this device"]').click()`);
    await until(browser, '!!document.querySelector("input[type=password]")');
    expect(await desktop.listDevices()).toMatchObject(oneDesktop);
  } finally {
    await browser.close();
  }
});
