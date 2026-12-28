import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { changeD1, startServers, type Servers } from "./servers";

/**
 * The dialogs, menus and lists on Base UI, above and below each other and in the Drawer, which stays on Radix UI
 * (ADR 0014, docs/analysis/settings-dialog-base-ui.md). It uses real keys and a real mouse: jsdom has no hit test and
 * no `inert`.
 */
const SESSION = `settings-dialog-${process.pid}`;
const SHOTS = process.env["DIALOG_SHOTS"] ?? join(homedir(), ".cache/duckbot/proof/dialogs");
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
const typeText = (text: string) => execFileSync("agent-browser", ["--session", SESSION, "keyboard", "type", text]);
/** Wait for the open and close animations (at most 200 ms). */
const settle = () => execFileSync("sleep", ["0.3"]);

const SETTINGS = `document.querySelector('[data-testid="settings"]')`;
/** Base UI keeps a closed list in the page. */
const MENU = `document.querySelector('[data-slot="select-content"][data-open],[data-slot="combobox-content"][data-open],[role="menu"][data-open]')`;
const settingsOpen = () => b.js<boolean>(`!!${SETTINGS}`);
const FOCUS_INSIDE = `!!${SETTINGS}?.contains(document.activeElement)`;
const focusInSettings = () => b.js<boolean>(FOCUS_INSIDE);
/** Press a key that moves the focus. At the last control, Base UI goes to the first one in the next frame. */
function pressInside(key: string) {
  b.press(key);
  b.waitFor(FOCUS_INSIDE, 3_000);
}
const focusName = () =>
  b.js<string>(`(document.activeElement.getAttribute("aria-label") ?? document.activeElement.textContent).trim()`);
const openSettings = (query: string, ready: string) => {
  b.open(`${servers.webUrl}${CHAT}?${query}`);
  b.waitFor(`!!${SETTINGS} && document.body.innerText.includes(${JSON.stringify(ready)})`);
  b.waitFor(`${SETTINGS}.contains(document.activeElement)`);
  settle();
};

beforeAll(async () => {
  mkdirSync(SHOTS, { recursive: true });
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
  const log = (...args: string[]) =>
    execFileSync("agent-browser", ["--session", SESSION, ...args], { encoding: "utf8" });
  log("console", "--clear");
  log("errors", "--clear");
  openSettings("settings=account", "Ways to sign in");
  expect(log("console") + log("errors")).not.toMatch(/hydrat|did not match|didn't match/i);
  for (const key of ["Shift+Tab", "Shift+Tab", ...Array<string>(20).fill("Tab")]) pressInside(key);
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
  ["list", "settings=general", "Time zone", '[aria-label="Time zone"]', '[data-open] [role="option"]'],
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
  expect(focusName()).toBe("Vault");
  expect(b.js(`document.activeElement.matches(":focus-visible")`)).toBe(true);
  // `clickButton` clicks from a script, which does not move the focus.
  b.js(`document.querySelector('button[aria-label="Add secret"]').focus()`);
  openNested();
  b.screenshot(join(SHOTS, "add-secret.png"));
  b.press("Escape");
  b.waitFor(`!${nested}`);
  settle();
  expect(settingsOpen()).toBe(true);
  expect(focusName()).toBe("Add secret");
  for (const key of ["Tab", "Tab", "Shift+Tab"]) pressInside(key);
  openNested();
  clickAt(60, 450);
  b.waitFor(`!${nested}`);
  settle();
  expect(settingsOpen()).toBe(true);
  // Now the same click closes Settings.
  clickAt(60, 450);
  b.waitFor(`!${SETTINGS}`);
});

it("asks before Delete, starts at Cancel, and gives the focus back to the menu button", () => {
  openSettings("settings=vault", "SAMPLE_TOKEN");
  const ask = `document.querySelector('[role="alertdialog"]')`;
  clickOn('[aria-label="SAMPLE_TOKEN options"]');
  b.waitFor(`!!${MENU}`);
  settle();
  clickOn('[role="menuitem"][data-variant="destructive"]');
  b.waitFor(`!!${ask} && !${MENU}`);
  settle();
  expect(focusName()).toBe("Cancel");
  b.screenshot(join(SHOTS, "delete.png"));
  b.press("Escape");
  b.waitFor(`!${ask}`);
  settle();
  expect(settingsOpen()).toBe(true);
  expect(focusName()).toBe("SAMPLE_TOKEN options");
});

it("opens New Bot as a drawer in a narrow window, with the focus inside", () => {
  b.viewport(390, 844);
  b.open(`${servers.webUrl}${CHAT}?new=bot`);
  const drawer = `document.querySelector('[data-slot="drawer-content"]')`;
  b.waitFor(`!!${drawer}?.contains(document.activeElement)`);
  execFileSync("sleep", ["1"]);
  const [bottom, buttons] = b.js<[number, [string, number, number][]]>(`(() => {
    const d = ${drawer};
    const list = [...d.querySelectorAll('[data-slot="drawer-footer"] button')];
    return [d.getBoundingClientRect().bottom, list.map((e) => [e.textContent, e.offsetHeight, e.offsetWidth])];
  })()`);
  b.screenshot(join(SHOTS, "new-bot-drawer.png"));
  expect(bottom).toBe(844);
  expect(buttons).toEqual([
    ["Create", 44, 358],
    ["Cancel", 44, 358],
  ]);
  b.press("Escape");
  b.waitFor(`!${drawer} && !location.search.includes("new=")`);
  b.viewport(1440, 900);
});

it("gives the focus back after the window becomes narrow while the dialog is open", () => {
  openSettings("settings=vault", "SAMPLE_TOKEN");
  const drawer = `document.querySelector('[data-slot="drawer-content"]')`;
  const dialog = `[...document.querySelectorAll('[data-slot="dialog-content"]')].some((d) => d.textContent.startsWith("Add secret"))`;
  b.js(`document.querySelector('button[aria-label="Add secret"]').focus()`);
  b.press("Enter");
  b.waitFor(dialog);
  b.resize(390, 844);
  b.waitFor(`!!${drawer}?.contains(document.activeElement) && !(${dialog})`);
  settle();
  b.press("Escape");
  b.waitFor(`!${drawer}`);
  settle();
  expect(settingsOpen()).toBe(true);
  expect(focusName()).toBe("Add secret");
  b.resize(1440, 900);
});

it("fills a narrow window with the list or one page, and moves the focus with them", () => {
  const heading = `${SETTINGS}?.querySelector("h2")?.textContent`;
  const seen = (title: string, focus: string) =>
    b.waitFor(
      `${heading} === ${JSON.stringify(title)} && (document.activeElement.getAttribute("aria-label") ?? document.activeElement.textContent).startsWith(${JSON.stringify(focus)})`,
    );
  b.viewport(390, 844);
  b.open(`${servers.webUrl}${CHAT}?settings`);
  seen("Settings", "Close");
  settle();
  expect(
    b.js(`(() => { const r = ${SETTINGS}.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()`),
  ).toEqual([0, 0, 390, 844]);
  b.screenshot(join(SHOTS, "settings-list.png"));
  clickOn('[data-tab="vault"] button');
  seen("Vault", "Back");
  b.waitText("SAMPLE_TOKEN");
  b.press("Enter");
  seen("Settings", "Vault");
  b.press("Escape");
  b.waitFor(`!${SETTINGS} && !location.search.includes("settings")`);
  // A detail page goes back to its tab, then to the list.
  b.open(`${servers.webUrl}${CHAT}?settings=skills&add=skill`);
  seen("Add a skill", "Back");
  b.press("Enter");
  b.waitFor(`${heading} === "Skills"`);
  b.clickButton("Back");
  b.waitFor(`${heading} === "Settings"`);
  b.viewport(1440, 900);
});

it.each([
  [1440, 900, "Close"],
  [390, 844, "Back"],
])("keeps the header in view for a link to a section at %i px", (width, height, control) => {
  b.viewport(width, height);
  b.open(`${servers.webUrl}${CHAT}?settings=account#notifications`);
  // The page scrolls to the section. The window itself must not scroll.
  b.waitFor(`(() => {
    const section = document.getElementById("notifications")?.getBoundingClientRect();
    return !!section && section.top >= 0 && section.bottom <= innerHeight;
  })()`);
  settle();
  expect(
    b.js(`(() => {
      const top = ${SETTINGS}.getBoundingClientRect().top;
      const button = ${SETTINGS}.querySelector('[aria-label="${control}"]').getBoundingClientRect();
      return [${SETTINGS}.scrollTop, button.top >= top];
    })()`),
  ).toEqual([0, true]);
  b.viewport(1440, 900);
});

it("keeps the section of a link in view when the sections above it load later", () => {
  b.viewport(390, 844);
  b.open(`${servers.webUrl}${CHAT}`);
  b.waitFor(`!!document.querySelector('[contenteditable="true"]')`);
  // Chrome keeps the place by itself (scroll anchoring). Not each WebView does.
  b.js(`(() => {
    const style = document.createElement("style");
    style.textContent = "* { overflow-anchor: none !important }";
    document.head.append(style);
    const load = window.fetch;
    window.fetch = async (...args) => {
      const path = new URL(String(args[0]?.url ?? args[0]), location.href).pathname;
      if (path.endsWith("/list-accounts") || path === "/api/email") await new Promise((done) => setTimeout(done, 1500));
      return load(...args);
    };
    history.pushState({}, "", "?settings=account#notifications");
    return true;
  })()`);
  const inView = `(() => {
    const section = document.getElementById("notifications")?.getBoundingClientRect();
    return !!section && section.top >= 0 && section.bottom <= innerHeight;
  })()`;
  b.waitFor(inView);
  expect(b.js<boolean>(`${SETTINGS}.innerText.includes("Allowed senders")`)).toBe(false);
  b.waitFor(`["Email and password only", "Allowed senders"].every((text) => ${SETTINGS}.innerText.includes(text))`);
  settle();
  expect(b.js<boolean>(inView)).toBe(true);
  // After the User scrolls, a change of the page does not take the User back.
  b.js(`(() => {
    const page = document.getElementById("notifications").parentElement;
    page.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
    page.parentElement.scrollTop = 0;
    page.style.paddingBottom = "80px";
    return true;
  })()`);
  settle();
  expect(b.js<boolean>(inView)).toBe(false);
  b.viewport(1440, 900);
});

it("chooses from a list in a drawer with the mouse, and closes only the list", () => {
  b.viewport(390, 844);
  b.open(`${servers.webUrl}/tasks`);
  b.clickButton("New task");
  const drawer = `document.querySelector('[data-slot="drawer-content"]')`;
  const bot = '[data-slot="drawer-content"] [role="combobox"]';
  b.waitFor(`!!${drawer}?.contains(document.activeElement)`);
  execFileSync("sleep", ["1"]);
  const openList = () => {
    clickOn(bot);
    b.waitFor(`!!${MENU}`);
    settle();
  };
  const onlyListClosed = () => {
    b.waitFor(`!${MENU}`);
    settle();
    expect(b.js(`!!${drawer}`)).toBe(true);
    expect(b.js(`document.activeElement === document.querySelector(${JSON.stringify(bot)})`)).toBe(true);
  };
  openList();
  clickOn('[data-open] [role="option"]');
  onlyListClosed();
  openList();
  b.press("Escape");
  onlyListClosed();
  b.press("Escape");
  b.waitFor(`!${drawer}`);
  b.viewport(1440, 900);
});

it("finds a setting with `/`, and clears the search before it closes Settings", () => {
  const field = `${SETTINGS}?.querySelector('input[aria-label="Search settings"]')`;
  openSettings("settings=account", "Ways to sign in");
  b.press("/");
  b.waitFor(`document.activeElement === ${field} && ${field}.value === ""`);
  typeText("theme");
  b.waitFor(`${field}.value === "theme"`);
  b.screenshot(join(SHOTS, "settings-search.png"));
  clickOn('nav[aria-label="Search settings"] button');
  b.waitFor(
    `location.search.includes("settings=general") && ${SETTINGS}.querySelector("h2").textContent === "General"`,
  );
  b.press("Escape");
  b.waitFor(`${field}?.value === "" && document.activeElement === ${field}`);
  expect(settingsOpen()).toBe(true);
  b.press("Escape");
  b.waitFor(`!${SETTINGS}`);

  // A narrow window has a separate page, and the bar stays at the bottom.
  b.viewport(390, 844);
  b.open(`${servers.webUrl}${CHAT}?settings`);
  clickOn("[data-search]");
  b.waitFor(`document.activeElement === ${field}`);
  typeText("theme");
  b.waitFor(`${field}.value === "theme" && ${SETTINGS}.querySelectorAll('[role="listitem"]').length === 1`);
  expect(b.js<number>(`${field}.getBoundingClientRect().bottom`)).toBeGreaterThan(780);
  b.screenshot(join(SHOTS, "settings-search-narrow.png"));
  b.clickButton("Back");
  b.waitFor(`${SETTINGS}.querySelector("h2").textContent === "Settings" && !!document.querySelector("[data-search]")`);
  b.viewport(1440, 900);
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
    b.waitFor(FOCUS_INSIDE);
    settle();
  };
  openFromPanel();
  // The mouse, the keyboard and the wheel reach Settings, not the panel below.
  clickOn('nav[aria-label="Settings"] [aria-label="You"] button:nth-of-type(2)');
  b.waitText("Time zone");
  pressInside("Tab");
  // The scroll lock of the panel cancels the wheel. `agent-browser mouse wheel` ignores the position of the mouse.
  const wheelWorks = b.js<boolean>(`(() => {
    const page = [...${SETTINGS}.querySelectorAll("div")].find((e) => getComputedStyle(e).overflowY === "auto");
    return page.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 200 }));
  })()`);
  expect(wheelWorks).toBe(true);
  // A list above both layers closes alone.
  clickOn('[aria-label="Time zone"]');
  b.waitFor(`!!${MENU}`);
  b.press("Escape");
  b.waitFor(`!${MENU}`);
  expect(settingsOpen()).toBe(true);
  settle();
  b.press("Escape");
  b.waitFor(`!${SETTINGS}`);
  settle();
  expect(b.js(`!!${panel} && !${panel}.inert && ${panel}.contains(document.activeElement)`)).toBe(true);
  // The panel works again: Escape leaves its page, then closes it.
  b.press("Escape");
  b.waitFor(`!location.search.includes("view=apps")`);
  expect(b.js(`!!${panel}`)).toBe(true);
  b.press("Escape");
  b.waitFor(`!${panel}`);
});

it.each([
  [1440, 900, "wide", "password-e2e-1", "password-e2e-2"],
  [390, 844, "phone", "password-e2e-2", "password-e2e-3"],
])("confirms above the password form, and keeps its text (%i × %i)", (width, height, name, current, next) => {
  b.viewport(width, height);
  openSettings("settings=account&show=sign-in", "Every way must use");
  clickOn('[aria-label="Email and password options"]');
  b.waitFor(`!!${MENU}`);
  settle();
  clickOn('[role="menuitem"]');
  b.waitFor(`!!document.querySelector("#new-password")`);
  settle();
  const valueOf = (id: string) => b.js<string>(`document.querySelector("#${id}").value`);
  const press = (label: string) => {
    const button = `[...document.querySelectorAll('[role="dialog"] button')].findLast((x) => x.textContent === ${JSON.stringify(label)})`;
    b.waitFor(`!!${button} && !${button}.disabled`);
    // `clickOn` uses the first match, so the mark of an earlier button must go.
    b.js(`document.querySelectorAll('[data-e2e="press"]').forEach((x) => x.removeAttribute("data-e2e"))`);
    b.js(`${button}.setAttribute("data-e2e", "press")`);
    clickOn('[data-e2e="press"]');
  };
  // On a phone, the drawer takes the focus and not its field, so no keyboard opens.
  const asked = `!!document.activeElement?.closest('[role="dialog"]')?.querySelector("#confirm-password")`;
  b.fill("#current-password", "wrong-password");
  b.fill("#new-password", next);
  b.screenshot(join(SHOTS, `change-password-${name}.png`));
  press("Change password");
  b.waitText("This password is not correct.");
  expect([valueOf("current-password"), valueOf("new-password")]).toEqual(["wrong-password", next]);
  b.fill("#current-password", current);

  // The sign-in becomes too old while the form is open.
  changeD1(servers.stateDir, "UPDATE session SET created_at = created_at - 172800000");
  press("Change password");
  b.waitFor(asked);
  settle();
  b.screenshot(join(SHOTS, `confirm-identity-${name}.png`));
  b.press("Escape");
  b.waitFor(`!document.querySelector("#confirm-password")`);
  expect([valueOf("current-password"), valueOf("new-password")]).toEqual([current, next]);

  press("Change password");
  b.waitFor(asked);
  settle();
  b.fill("#confirm-password", current);
  press("Continue");
  b.waitText("Password changed");
  b.waitFor(`!document.querySelector("#new-password")`);
  // This device stays logged in.
  openSettings("settings=account&show=sign-in", "Every way must use");
});

it("stops the moving names of the App catalog on hover, on touch, and with Reduce Motion", () => {
  const names = '[data-slot="catalog-names"]';
  const style = (property: string) =>
    `getComputedStyle(document.querySelector('[data-slot="catalog-track"]')).${property}`;
  b.viewport(1440, 900);
  mouse("move", "2", "2");
  openSettings("settings=apps", "Start here");
  b.waitFor(`${style("animationPlayState")} === "running" && ${style("animationName")} === "catalog-names"`);

  // Three rows of 36 px.
  expect(b.js<number>(`document.querySelector('${names}').clientHeight`)).toBeGreaterThan(108);

  b.hover(names);
  b.waitFor(`${style("animationPlayState")} === "paused"`);
  mouse("move", "2", "2");
  b.waitFor(`${style("animationPlayState")} === "running"`);

  b.js(
    `document.querySelector('${names}').dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" }))`,
  );
  b.waitFor(`${style("animationPlayState")} === "paused"`);

  // The last check of this file: the setting stays on in this browser.
  execFileSync("agent-browser", ["--session", SESSION, "set", "media", "light", "reduced-motion"]);
  b.waitFor(`${style("animationName")} === "none"`);
});
