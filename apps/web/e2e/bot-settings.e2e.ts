import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApiClient, type ApiClient } from "@duckbot/data";
import { FakeDaemon, makeGitRepo } from "@duckbot/harness/testing";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * Models, Apps, Skills and Computers of one Bot (M23-16) in a real browser, with a fake Desktop, a fake App,
 * a fake MCP server and a fake Skill. Screenshots: set BOT_SETTINGS_SHOTS=<dir>.
 */

const BOT = "chief-of-staff";
const SHOTS = process.env["BOT_SETTINGS_SHOTS"];
const email = `bot-settings-${Date.now()}@example.com`;
const password = "password-e2e-1234";

let servers: Servers;
let a: Browser;
let api: ApiClient;
let daemon: FakeDaemon;
let desktopId: string;
let first: string;
let second: string;

/** Waits between the checks, so the fake services and the fake Desktop in this process can answer. */
async function until(what: string, check: () => unknown, timeoutMs = 30_000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out: ${what}\n${a.js<string>("document.body.innerText.slice(-1500)")}`);
}
const text = (value: string) => () => a.js(`document.body.innerText.includes(${JSON.stringify(value)})`);
const control = (role: string, name: string) =>
  `[...document.querySelectorAll('[role="${role}"]')].find((e) => __visible(e) && e.getAttribute("aria-label") === ${JSON.stringify(name)})`;
const checked = (role: string, name: string) =>
  a.js<string | null>(`${control(role, name)}?.getAttribute("aria-checked") ?? null`);
const click = (role: string, name: string) => a.js(`(${control(role, name)}.click(), true)`);
/** Opens one page of the Bot Panel. */
async function open(view: string, ready: string) {
  a.open(`${servers.webUrl}/chat/${BOT}?panel=profile&view=${view}`);
  await until(`${view} shows ${ready}`, text(ready), 60_000);
}
function shot(name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  a.screenshot(join(SHOTS, `${name}.png`));
}

beforeAll(async () => {
  servers = await startServers({ webPort: 3171, emulatePort: 4171, fakePort: 4271 });
  a = openBrowser(`bot-settings-${process.pid}`);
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
  await api.signUpEmail({ name: "E2E", email, password });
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

  await api.saveSecret({
    name: "COMPOSIO_API_KEY",
    kind: "tool",
    vendor: null,
    binding: { host: "backend.composio.dev", header: "x-api-key", scheme: "" },
    value: "ck-e2e-fake-composio-0001",
  });
  await api.connectApp("github");
  await fetch(`${servers.fakeUrl}/__fake/composio/connect`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ toolkit: "github" }),
  });
  await api.refreshApps();
  await api.addMcpServer({ name: "Records", url: `${servers.fakeUrl}/mcp` });
  const review = await api.reviewSkill({ source: "github", repo: "acme/skills", path: "skills/weekly-review" });
  await api.installSkill({ reviewId: review.reviewId });

  const root = realpathSync(mkdtempSync(join(tmpdir(), "bot-settings-")));
  const repo = (name: string) => {
    mkdirSync(join(root, name));
    return makeGitRepo(join(root, name));
  };
  first = repo("website");
  second = repo("reports");
  daemon = new FakeDaemon({
    folders: [
      { path: first, name: "website" },
      { path: second, name: "reports" },
    ],
    pingMs: 5000,
  });
  const pairing = await daemon.startPairing(servers.webUrl);
  await api.confirmDesktopPairing(pairing.code);
  desktopId = await daemon.pollPairing(servers.webUrl, pairing.pairingId);
  await daemon.connect(servers.webUrl);
  await until("the Desktop is online", async () => {
    const desktop = (await api.getComputers()).desktops.find((d) => d.id === desktopId);
    return desktop?.presence === "online" && desktop.folders.length === 2;
  });
  // The computer and the folder that the Bot has before the User opens the page.
  await api.updateBotSettings(BOT, { execution: "desktop", desktopId, workingFolder: first });

  a.open(`${servers.webUrl}/sign-in`);
  await until("sign-in page", text("Sign in to Duck Bot"), 90_000);
  a.fill("input[type=email]", email);
  a.fill("input[type=password]", password);
  a.clickButton("Sign in");
  await until("chat", () => a.url().endsWith(`/chat/${BOT}`), 60_000);
}, 180_000);

afterAll(() => {
  daemon?.close();
  a?.close();
  servers?.stop();
});

describe("Models of one Bot", () => {
  it("shows the three cards of Settings, with Default first in the picker", async () => {
    await open("models", "Default uses your choice in Settings.");
    for (const card of ["Main model", "Background model", "Backup model", "Image model"])
      expect(text(card)()).toBe(true);
    shot("models");
    a.js(
      `([...document.querySelectorAll("button")].find((b) => __visible(b) && b.textContent.includes("Main model")).click(), true)`,
    );
    await until("the picker", () => a.js(`!!document.querySelector('[data-slot="popover-content"]')`));
    shot("models-picker");
    const rows = a.js<string[]>(
      `[...document.querySelectorAll('[data-slot="popover-content"] [aria-label="Main model"] [role="radio"]')].map(__name)`,
    );
    expect(rows[0]).toMatch(/^Default/);
  });
});

describe("Apps and Skills of one Bot", () => {
  it.each([
    ["apps", "More apps", "GitHub", "disabledApps"],
    ["apps", "More apps", "Records", "disabledMcpServers"],
    ["skills", "More skills", "Weekly Review", "disabledSkills"],
  ] as const)("%s (%s): %s is off for this Bot only, also after a reload", async (view, ready, name, key) => {
    const other = await api.createBot({ name: `Other ${name}`, character: "code-bot", description: "Another Bot." });
    await open(view, ready);
    await until(`${name} is on`, () => checked("switch", name) === "true");
    click("switch", name);
    await until("saved", async () => (await api.getBotSettings(BOT))[key].length === 1);
    await open(view, ready);
    await until(`${name} is off`, () => checked("switch", name) === "false");
    shot(`${view}-${key}`);
    expect((await api.getBotSettings(other.slug))[key]).toEqual([]);
  });

  it("keeps the App connected and shows the publisher of the Skill", async () => {
    expect((await api.listApps()).connections.find((c) => c.toolkit === "github")?.status).toBe("connected");
    await open("skills", "By acme");
  });
});

describe("Computers of one Bot", () => {
  const starts = () =>
    a.js<string[]>(
      `[...document.querySelectorAll('[data-slot="choice-section"] label')].filter((l) => l.textContent.includes("Starts here")).map((l) => l.querySelector('[role="radio"]').getAttribute("aria-label"))`,
    );

  it("shows the current folder, and saves another one", async () => {
    await open("computers", "Starts here");
    expect(text("Online")()).toBe(true);
    expect(starts()).toEqual([expect.stringContaining("website")]);
    const other = a.js<string>(
      `[...document.querySelectorAll('[role="radio"]')].map(__name).find((n) => n.includes("reports"))`,
    );
    click("radio", other);
    await until("saved", async () => (await api.getBotSettings(BOT)).workingFolder === second);
    await open("computers", "Starts here");
    expect(starts()).toEqual([other]);
    shot("computers");
  });

  it("refuses a folder that the Desktop does not allow, also in a direct request", async () => {
    for (const body of [{ desktopId, workingFolder: "/etc" }, { workingFolder: "/etc" }])
      await expect(api.updateBotSettings(BOT, body)).rejects.toMatchObject({ status: 409 });
    expect(await api.getBotSettings(BOT)).toMatchObject({ desktopId, workingFolder: second });
  });

  it("goes back to the saved folder when the Desktop removed the new one", async () => {
    await open("computers", "Starts here");
    const gone = a.js<string>(
      `[...document.querySelectorAll('[role="radio"]')].map(__name).find((n) => n.includes("website"))`,
    );
    daemon.setFolders([{ path: second, name: "reports" }]);
    await until("the server has the new list", async () => {
      const desktop = (await api.getComputers()).desktops.find((d) => d.id === desktopId);
      return desktop?.folders.length === 1;
    });
    // The page can already have the new list. Then the User has no row to select.
    if (a.js(`!!${control("radio", gone)}`)) {
      click("radio", gone);
      await until("the row goes away", () => a.js(`!${control("radio", gone)}`));
    }
    expect((await api.getBotSettings(BOT)).workingFolder).toBe(second);
    expect(starts()).toEqual([expect.stringContaining("reports")]);
  });

  it("works on a phone, without a wide page", async () => {
    a.viewport(390, 844);
    for (const [view, ready] of [
      ["models", "Default uses your choice in Settings."],
      ["apps", "More apps"],
      ["skills", "More skills"],
      ["computers", "Starts here"],
    ] as const) {
      await open(view, ready);
      expect(a.js(`document.documentElement.scrollWidth <= innerWidth`)).toBe(true);
      shot(`phone-${view}`);
    }
  });
});

it("shows the complete Spend and Delete rules in the Bot Panel", async () => {
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
  ] as const) {
    a.viewport(width, height);
    a.open(`${servers.webUrl}/chat/${BOT}?panel=policy&mode=custom`);
    await until("Custom Policy", text("Deny blocks spending"));
    const rules = a.js<
      string[]
    >(`[...document.querySelectorAll('[data-testid="bot-panel"] [data-slot="item-description"]')]
      .filter((e) => e.scrollHeight <= e.clientHeight + 1).map((e) => e.textContent)`);
    expect(rules).toContainEqual(expect.stringContaining("Deny blocks spending"));
    expect(rules).toContainEqual(expect.stringContaining("force-push"));
  }
});
