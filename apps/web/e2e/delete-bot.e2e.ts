import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createApiClient, type ApiClient } from "@duckbot/data";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * Delete Bot (#86) in a real browser, with the real Durable Objects: who can delete, the file of `Download first`,
 * the dialog while a Run works, and the app after the deletion. Screenshots: set DELETE_BOT_SHOTS=<dir>.
 */
const COS = "chief-of-staff";
const BOT = "code-bot";
const SHOTS = process.env["DELETE_BOT_SHOTS"];
const password = "password-e2e-1234";
const email = `delete-bot-${crypto.randomUUID()}@example.test`;
/** The User typed one value and saved one in Memory before they were Secrets. A tool returns the third one. */
const TYPED = `typed-${crypto.randomUUID()}`;
const REMEMBERED = `remembered-${crypto.randomUUID()}`;
const TOOL = `tool-${crypto.randomUUID()}`;

let servers: Servers;
let a: Browser;
let api: ApiClient;
let other: ApiClient;

const newUser = async (address: string) => {
  let token: string | null = null;
  const client = createApiClient({
    baseUrl: servers.webUrl,
    auth: { kind: "bearer", getToken: () => token, onToken: (next) => void (token = next) },
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", servers.webUrl);
      return fetch(input, { ...init, headers });
    },
  });
  await client.signUpEmail({ name: "Alex Adams", email: address, password });
  const model = { vendor: "openai", model: "duckbot-echo" } as const;
  await client.setModelSlots({ main: { model, effort: "medium" }, background: null, backup: null });
  await client.saveSecret({
    name: "OPENAI_API_KEY",
    kind: "model-key",
    vendor: "openai",
    binding: { host: "api.openai.com", header: "authorization", scheme: "Bearer " },
    value: "sample-openai-key-0001",
  });
  await client.applyOnboarding({ action: "skip" });
  return client;
};
const until = async (fn: () => Promise<boolean>) => {
  for (let i = 0; i < 150; i++) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Timed out");
};
const status = (work: Promise<unknown>) =>
  work.then(
    () => 200,
    (error: { status?: number }) => error.status,
  );
const shot = (name: string) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  a.screenshot(join(SHOTS, `${name}.png`));
};
const DIALOG = `document.querySelector('[role="alertdialog"]')`;
const inDialog = (text: string) => `!!${DIALOG}?.innerText.includes(${JSON.stringify(text)})`;
const secret = (name: string, value: string) =>
  api.saveSecret({
    name,
    kind: "tool",
    vendor: null,
    binding: { host: "canary.example.com", header: "x-canary", scheme: "" },
    value,
  });
const say = async (text: string, done: string) => {
  a.typeInComposer(text);
  a.press("Enter");
  await until(async () => JSON.stringify(await api.listMessages(BOT)).includes(done));
};

beforeAll(async () => {
  servers = await startServers({ webPort: 3161, emulatePort: 4171, fakePort: 4271 });
  a = openBrowser(`delete-bot-${process.pid}`);
  api = await newUser(email);
  other = await newUser(`delete-bot-${crypto.randomUUID()}@example.test`);
  await api.createBot({ name: "Code Bot", character: "code-bot", description: "Writes code." });
  a.open(`${servers.webUrl}/sign-in`);
  a.waitText("Sign in to Duck Bot", 90_000);
  a.fill("input[type=email]", email);
  a.fill("input[type=password]", password);
  a.clickButton("Sign in");
  a.waitFor(`!location.pathname.startsWith("/sign-in")`, 60_000);
  a.open(`${servers.webUrl}/chat/${BOT}`);
  await say(`My key is ${TYPED}`, "Echo: My key");
  await api.addLongTerm(BOT, `The door code is ${REMEMBERED}`);
  await secret("TYPED_KEY", TYPED);
  await secret("MEMORY_KEY", REMEMBERED);
  await secret("TOOL_KEY", TOOL);
  await say("/canary TOOL_KEY canary.example.com", "Done: ");
});
afterAll(() => {
  a?.close();
  servers?.stop();
});

it("refuses a request without a session, from another User, and for the Chief of Staff", async () => {
  const id = (await api.listBots()).find((bot) => bot.slug === BOT)!.id;
  const url = `${servers.webUrl}/api/bots/${BOT}`;
  const headers = { origin: servers.webUrl };
  expect((await fetch(`${url}?id=${id}`, { method: "DELETE", headers })).status).toBe(401);
  expect((await fetch(`${url}/export`, { headers })).status).toBe(401);
  expect(await status(other.deleteBot(BOT, id))).toBe(404);
  expect(await status(other.deleteBot(id))).toBe(404);
  expect(await status(other.exportBot(BOT))).toBe(404);
  expect(await status(api.deleteBot(COS))).toBe(409);
  expect((await api.listBots()).map((bot) => bot.slug)).toEqual(expect.arrayContaining([COS, BOT]));

  a.open(`${servers.webUrl}/chat/${COS}?panel=profile&delete=1`);
  a.waitText("Works with");
  expect(a.js<boolean>(`document.body.innerText.includes("Delete Bot") || !!${DIALOG}`)).toBe(false);
});

it("downloads the chats and the Memory without a Secret value", () => {
  a.open(`${servers.webUrl}/chat/${BOT}?panel=profile`);
  a.waitText("Removes its chats and Memory");
  a.js(`(window.__saved = [], URL.createObjectURL = (blob) => (window.__saved.push(blob), "blob:none"), true)`);
  a.js(
    `([...document.querySelectorAll("button")].find((x) => x.innerText.includes("Removes its chats")).click(), true)`,
  );
  a.waitFor(inDialog("Delete Code Bot?"));
  a.waitFor(inDialog("Chats and Memory"));
  // This Bot has no Routine.
  a.waitFor(`!${inDialog("Routine")}`);
  shot("dialog");
  a.clickButton("Download first");
  a.waitFor("window.__saved.length === 1");
  const file = a.js<string>("window.__saved[0].text()");
  expect(file).toContain("My key is [secret]");
  expect(file).toContain("The door code is [secret]");
  expect(file).toContain("Tool: echo_secret");
  for (const value of [TYPED, REMEMBERED, TOOL]) {
    expect(file).not.toContain(value);
    expect(servers.logs()).not.toContain(value);
  }
  expect(a.js<boolean>(inDialog("Could not save"))).toBe(false);
});

it("stops the active Run, deletes the Bot, and goes to a chat that exists", async () => {
  a.open(`${servers.webUrl}/chat/${BOT}`);
  a.typeInComposer("/slowstep 60");
  a.press("Enter");
  a.waitFor(`!!document.querySelector('button[aria-label="Stop"]')`);
  a.open(`${servers.webUrl}/chat/${BOT}?panel=profile&delete=1`);
  a.waitFor(inDialog("Code Bot is working"));
  a.waitFor(inDialog("Stops now"));
  shot("working");
  a.clickButton("Stop and delete");
  a.waitFor(`location.pathname === "/chat/${COS}" && !location.search`, 60_000);
  a.waitText("Code Bot is deleted");
  expect(a.js<boolean>(`!!${DIALOG}`)).toBe(false);
  a.waitFor(`!document.querySelector('a[href*="/chat/${BOT}"]')`);
  expect((await api.listBots()).map((bot) => bot.slug)).toEqual([COS]);
  expect(await status(api.listMessages(BOT))).toBe(404);
  expect(await status(api.deleteBot(BOT))).toBe(404);

  shot("after");

  // An old link shows no chat of the Bot.
  a.open(`${servers.webUrl}/chat/${BOT}`);
  a.waitText("Page not found");
});
