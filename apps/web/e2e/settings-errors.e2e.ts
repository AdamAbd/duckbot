import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createApiClient, type ApiClient } from "@duckbot/data";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * Settings and the Bot Panel when something goes wrong (#87), in a real browser: text that is not saved, with the
 * history, keys and mouse of the browser, and a save without a network. Screenshots: set SETTINGS_ERRORS_SHOTS=<dir>.
 */
const CHAT = "/chat/chief-of-staff";
const SHOTS = process.env["SETTINGS_ERRORS_SHOTS"];
const SESSION = `settings-errors-${process.pid}`;
const email = `settings-errors-${crypto.randomUUID()}@example.test`;
const password = "password-e2e-1234";

let servers: Servers;
let b: Browser;
let api: ApiClient;

const agent = (...args: string[]) => execFileSync("agent-browser", ["--session", SESSION, ...args]);
const shot = (name: string) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  b.screenshot(join(SHOTS, `${name}.png`));
};
const waitAt = (path: string) => b.waitFor(`location.pathname + location.search === ${JSON.stringify(path)}`);
const QUESTION = `[...document.querySelectorAll('[role="alertdialog"]:is([data-open],[data-state="open"])')].find((d) => d.textContent.includes("Discard your changes?"))`;
/** Answers the question in the page: it moves while it opens. */
const answer = (label: "Keep editing" | "Discard", way: string) => {
  try {
    b.waitFor(`!!${QUESTION}`);
  } catch (error) {
    throw new Error(`No question after: ${way}`, { cause: error });
  }
  b.js(
    `([...${QUESTION}.querySelectorAll("button")].find((x) => __name(x) === ${JSON.stringify(label)}).click(), true)`,
  );
  // Settings takes no key and no click before the question is out of the page.
  b.waitFor(`!document.querySelector('[role="alertdialog"]')`);
};
const value = (id: string) => b.js<string>(`document.getElementById(${JSON.stringify(id)}).value`);
const SWITCH = (name: string) => `document.querySelector('[role="switch"][aria-label=${JSON.stringify(name)}]')`;
const isOn = (name: string) => `${SWITCH(name)}?.getAttribute("aria-checked") === "true"`;
const count = (text: string) => b.js<number>(`document.body.innerText.split(${JSON.stringify(text)}).length - 1`);

beforeAll(async () => {
  servers = await startServers({ webPort: 3181, emulatePort: 4181, fakePort: 4281 });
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
});

it("asks before typed text goes away, for each way to leave the page", () => {
  const page = `${CHAT}?settings=apps&add=mcp`;
  b.open(`${servers.webUrl}${CHAT}?settings=apps`);
  // Opened in the app, so Back of the browser stays in the app.
  b.clickButton("Add custom MCP");
  waitAt(page);
  b.fill("#mcp-name", "Linear");

  const ways: Record<string, () => void> = {
    Escape: () => b.press("Escape"),
    // The page behind Settings.
    outside: () => {
      agent("mouse", "move", "8", "450");
      agent("mouse", "down");
      agent("mouse", "up");
    },
    close: () => b.clickButton("Close"),
    "Back in Settings": () => b.clickButton("Back"),
    "another tab": () => b.clickButton("Vault"),
    "Back of the browser": () => void b.js("(history.back(), true)"),
  };
  for (const [name, leave] of Object.entries(ways)) {
    leave();
    answer("Keep editing", name);
    // Back of the browser returns to the page in a later event.
    waitAt(page);
    expect(value("mcp-name"), name).toBe("Linear");
  }
  b.press("Escape");
  b.waitFor(`!!${QUESTION}`);
  shot("discard-question");
  answer("Discard", "Escape");
  waitAt(CHAT);
});

it("keeps the draft of a Bot without a question", () => {
  b.open(`${servers.webUrl}${CHAT}?panel=profile`);
  const field = `document.querySelector("#bot-instructions")`;
  b.waitFor(`!!${field}`);
  b.fill("#bot-instructions", "Write short answers.");
  b.clickButton("Close");
  waitAt(CHAT);
  expect(b.js<boolean>(`!!${QUESTION}`)).toBe(false);
  b.js("(history.back(), true)");
  b.waitFor(`${field}?.value === "Write short answers."`);
});

it("without a network, a save returns to the old choice and says so one time", async () => {
  b.open(`${servers.webUrl}${CHAT}?panel=policy&view=runs`);
  b.waitFor(isOn("Heartbeat"));
  agent("set", "offline", "on");
  try {
    b.js(`(${SWITCH("Heartbeat")}.click(), true)`);
    b.waitText("Could not save. Try again.");
    expect(b.js<boolean>(isOn("Heartbeat"))).toBe(true);
    expect(count("Could not save.")).toBe(1);
    shot("save-offline");
  } finally {
    agent("set", "offline", "off");
  }
  // The refused choice does not go out later.
  expect((await api.getBotSettings("chief-of-staff")).heartbeat.enabled).toBe(true);
  b.js(`(${SWITCH("Heartbeat")}.click(), true)`);
  b.waitFor(`!(${isOn("Heartbeat")})`);
  b.waitFor(`!document.body.innerText.includes("Could not save.")`);
});

it("keeps a narrow Settings draft on Back until the User confirms", () => {
  b.viewport(390, 844);
  b.open(servers.webUrl + CHAT + "?settings=apps&add=mcp");
  b.waitFor('!!document.querySelector("#mcp-name")');
  b.fill("#mcp-name", "Draft");
  b.clickButton("Back");
  answer("Keep editing", "narrow Back");
  expect(value("mcp-name")).toBe("Draft");
  b.clickButton("Back");
  answer("Discard", "narrow Back");
  b.waitFor('!document.querySelector("#mcp-name")');
  b.viewport(1440, 900);
});
