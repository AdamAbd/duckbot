import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * The Settings Modal on Base UI with menus, lists and dialogs from Radix UI above and below it (ADR 0014,
 * docs/analysis/settings-dialog-base-ui.md). It uses real keys and a real mouse: jsdom has no hit test and no `inert`.
 */
const SESSION = `settings-dialog-${process.pid}`;
const CHAT = "/chat/chief-of-staff";
let servers: Servers;
let b: Browser;

const mouse = (...args: string[]) => execFileSync("agent-browser", ["--session", SESSION, "mouse", ...args]);
function clickAt(x: number, y: number) {
  mouse("move", String(x), String(y));
  mouse("down");
  mouse("up");
}
/** A real click on the middle of the first element that matches. */
function clickOn(selector: string) {
  b.waitFor(`!!document.querySelector(${JSON.stringify(selector)})`);
  settle();
  const [x, y] = b.js<[number, number]>(
    `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]; })()`,
  );
  clickAt(x, y);
}
/** Wait until the open and close animations end. */
const settle = () =>
  b.js(`Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity)
    .map((a) => a.finished.catch(() => {}))).then(() => new Promise((r) => setTimeout(() => r(true), 100)))`);

const SETTINGS = `document.querySelector('nav[aria-label="Settings"]')?.closest('[role="dialog"]')`;
const MENU = `document.querySelector('[role="listbox"],[role="menu"]')`;
const settingsOpen = () => b.js<boolean>(`!!${SETTINGS}`);
const focusInSettings = () => b.js<boolean>(`!!${SETTINGS}?.contains(document.activeElement)`);
const focusName = () =>
  b.js<string>(`(document.activeElement.getAttribute("aria-label") ?? document.activeElement.textContent).trim()`);
const openSettings = (query: string, ready: string) => {
  b.open(`${servers.webUrl}${CHAT}?${query}`);
  b.waitFor(`!!${SETTINGS} && document.body.innerText.includes(${JSON.stringify(ready)})`);
  b.waitFor(`${SETTINGS}.contains(document.activeElement)`);
  settle();
};

beforeAll(async () => {
  servers = await startServers({ webPort: 3107, emulatePort: 4121, fakePort: 4194 });
  b = openBrowser(SESSION);
  b.open(`${servers.webUrl}/sign-in`);
  const post = (path: string, body: unknown) =>
    b.js<number>(`fetch(${JSON.stringify(path)}, { method: "POST", headers: { "content-type": "application/json" },
      body: ${JSON.stringify(JSON.stringify(body))} }).then((r) => r.status)`);
  const email = `settings-dialog-${crypto.randomUUID()}@example.test`;
  expect(post("/api/auth/sign-up/email", { name: "Alex Adams", email, password: "password-e2e-1" })).toBe(200);
  const binding = { host: "example.test", header: "authorization", scheme: "Bearer " };
  const secret = { name: "SAMPLE_TOKEN", kind: "tool", vendor: null, binding, value: "sample-value-0001" };
  expect(post("/api/vault/secrets", secret)).toBe(201);
});
afterAll(() => {
  b?.close();
  servers?.stop();
});

it("hydrates, keeps the focus inside, and gives it back to the control that opened it", () => {
  openSettings("settings=account", "Time zone");
  expect(b.js(`document.documentElement.outerHTML.includes("Hydration failed")`)).toBe(false);
  for (const key of ["Shift+Tab", "Shift+Tab", ...Array<string>(20).fill("Tab")]) {
    b.press(key);
    expect(focusInSettings(), key).toBe(true);
  }
  b.press("Escape");
  b.waitFor(`!${SETTINGS}`);

  clickOn('[aria-label="Account menu"]');
  b.waitFor(`!!${MENU}`);
  b.press("ArrowDown");
  b.press("Enter");
  b.waitFor(`!!${SETTINGS} && !${MENU}`);
  settle();
  expect(focusInSettings()).toBe(true);
  b.press("Escape");
  b.waitFor(`!${SETTINGS} && document.activeElement?.getAttribute("aria-label") === "Account menu"`);
});

it.each([
  ["list", "settings=account", "Time zone", '[aria-label="Theme"]', '[role="option"]'],
  ["menu", "settings=vault", "SAMPLE_TOKEN", '[aria-label="SAMPLE_TOKEN options"]', '[role="menuitem"]'],
])("closes only the %s that is open in Settings", (_, query, ready, trigger, item) => {
  openSettings(query, ready);
  const label = b.js<string>(`document.querySelector(${JSON.stringify(trigger)}).getAttribute("aria-label")`);
  const openMenu = () => {
    clickOn(trigger);
    b.waitFor(`!!${MENU}`);
    settle();
  };
  const onlyMenuClosed = () => {
    b.waitFor(`!${MENU}`);
    settle();
    expect(settingsOpen()).toBe(true);
  };

  openMenu();
  b.press("Escape");
  onlyMenuClosed();
  expect(focusName()).toBe(label);

  // Outside the menu: first in Settings, then on the page behind it.
  for (const [x, y] of [
    [700, 780],
    [60, 450],
  ] as const) {
    openMenu();
    clickAt(x, y);
    onlyMenuClosed();
    expect(focusInSettings()).toBe(true);
  }

  openMenu();
  clickOn(item);
  onlyMenuClosed();
});

it("closes only the dialog that is open above Settings", () => {
  openSettings("settings=vault", "SAMPLE_TOKEN");
  const nested = `[...document.querySelectorAll('[role="dialog"]')].some((d) => d.textContent.startsWith("Add secret"))`;
  const openNested = () => {
    b.clickButton("Add secret");
    b.waitFor(nested);
    settle();
    expect(focusInSettings()).toBe(false);
  };
  openNested();
  b.press("Escape");
  b.waitFor(`!${nested}`);
  expect(settingsOpen()).toBe(true);
  // The dialog above had no trigger, so it leaves the focus on the page. The next Tab must stay in Settings.
  for (const key of ["Tab", "Tab", "Shift+Tab"]) {
    b.press(key);
    expect(focusInSettings(), key).toBe(true);
  }
  openNested();
  clickAt(60, 450);
  b.waitFor(`!${nested}`);
  settle();
  expect(settingsOpen()).toBe(true);
  // Now the same click closes Settings.
  clickAt(60, 450);
  b.waitFor(`!${SETTINGS}`);
});

it("works above the Bot Panel, which stays open", () => {
  const panel = `document.querySelector('[data-testid="bot-panel"]')`;
  b.open(`${servers.webUrl}${CHAT}?panel=profile&view=apps`);
  b.waitText("More apps");
  settle();
  const openFromPanel = () => {
    b.js(
      `(() => { const row = [...${panel}.querySelectorAll("button,[role=button]")].find((e) => e.textContent.includes("More apps")); row.focus(); return true; })()`,
    );
    b.press("Enter");
    b.waitFor(`!!${SETTINGS} && ${SETTINGS}.contains(document.activeElement)`);
    settle();
  };
  openFromPanel();
  // The mouse, the keyboard and the wheel reach Settings, not the panel below.
  clickOn('nav[aria-label="Settings"] button:nth-of-type(1)');
  b.waitText("Time zone");
  b.press("Tab");
  expect(focusInSettings()).toBe(true);
  const scroller = `[...${SETTINGS}.querySelectorAll("div")].find((e) => getComputedStyle(e).overflowY === "auto")`;
  expect(b.js(`${scroller}.scrollHeight > ${scroller}.clientHeight`)).toBe(true);
  mouse("move", "860", "600");
  mouse("wheel", "200");
  b.waitFor(`${scroller}.scrollTop > 0`);
  b.js(`(${scroller}.scrollTop = 0, true)`);
  // A list above both layers closes alone.
  clickOn('[aria-label="Theme"]');
  b.waitFor(`!!${MENU}`);
  b.press("Escape");
  b.waitFor(`!${MENU}`);
  expect(settingsOpen()).toBe(true);
  settle();
  b.press("Escape");
  b.waitFor(`!${SETTINGS}`);
  settle();
  expect(b.js(`!!${panel} && !${panel}.inert && ${panel}.contains(document.activeElement)`)).toBe(true);
  b.press("Escape");
  b.waitFor(`!${panel}`);
});
