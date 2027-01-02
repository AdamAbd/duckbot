import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { WINDOW } from "./measure/data";
import { openChrome, openDesktopWindow, type SurfaceDriver } from "./measure/surface";
import { until } from "./measure/tasks";
import { RELEASE_PAGES } from "./release-pages";
import { SAMPLE } from "./screens/sample";
import { PASSWORD, Studio } from "./screens/studio";
import { startServers } from "./servers";

const desktop = process.env["KEYBOARD_DESKTOP_APP"];
const out = process.env["KEYBOARD_SHOTS"];
let studio: Studio;
let surface: SurfaceDriver;
let signIn: Awaited<ReturnType<typeof audit>>;

beforeAll(async () => {
  const servers = await startServers({ webPort: 3669, emulatePort: 4669, fakePort: 4670 });
  studio = new Studio(servers, []);
  await studio.signUp();
  await studio.seedBots();
  await studio.send("research-bot", "/send dana@example.com The launch moves to Friday");
  surface = desktop
    ? await openDesktopWindow(desktop, servers.webUrl, WINDOW)
    : await openChrome(servers.webUrl, WINDOW);
  await surface.signOut();
  await until(surface, '!!document.querySelector("input[type=password]")');
  if (out) mkdirSync(out, { recursive: true });
  signIn = await audit(RELEASE_PAGES[0]);
  await surface.type("input[type=email]", SAMPLE.email);
  await surface.type("input[type=password]", PASSWORD);
  await surface.enter();
  await until(surface, "!!document.querySelector('[contenteditable=\"true\"]')");
});
afterAll(async () => {
  await surface?.close();
  studio?.close();
});

// The indicator can be on an input group. Ignore zero-width and transparent utility shadows.
const FOCUS = String.raw`(() => {
  const e = document.activeElement;
  const r = e.getBoundingClientRect();
  const painted = color => color !== "transparent" && !/(?:,|\/)\s*0%?\s*\)/.test(color);
  const indicator = node => {
    const css = getComputedStyle(node);
    if (css.outlineStyle !== "none" && parseFloat(css.outlineWidth) > 0 && painted(css.outlineColor)) return "outline";
    return css.boxShadow.split(/,(?![^()]*\))/).some(shadow =>
      /\b0px 0px 0px [1-9][\d.]*px\b/.test(shadow) && painted(shadow)) ? "ring" : null;
  };
  const group = e.closest(".focus-line-within");
  const bubble = e.matches('[data-slot="message-actions"]') && e.querySelector('[data-slot="bubble-content"]');
  const selfStyle = getComputedStyle(e);
  return {tag:e.tagName,slot:e.dataset.slot,visible:e.matches(":focus-visible"),
    indicator:indicator(e) || (group && indicator(group)) || (bubble && indicator(bubble)) ||
      // The text cursor marks a text field. A line around the Composer would stay while the User writes.
      (e.isContentEditable && painted(selfStyle.caretColor) ? "caret" : null),
    outlineWidth: parseFloat(selfStyle.outlineWidth),
    outlineColor: selfStyle.outlineColor,
    inView: r.height > 0 && r.width > 0 && r.left < innerWidth && r.top < innerHeight && r.bottom > 0 && r.right > 0,
    hidden: !!e.closest('[inert],[aria-hidden="true"]') || selfStyle.visibility!=="visible"};
})()`;

type FocusInfo = {
  tag: string;
  slot?: string;
  visible: boolean;
  indicator: string | null;
  outlineWidth: number;
  outlineColor: string;
  inView: boolean;
  hidden: boolean;
};

async function tabTo(target: string) {
  for (let step = 1; step <= 60; step++) {
    await surface.key("Tab");
    if (await surface.js<boolean>(`(() => {const e=document.activeElement;return ${target}})()`)) {
      // Wait for the focus ring to finish its transition.
      await new Promise((resolve) => setTimeout(resolve, 250));
      return { steps: step, ...(await surface.js<FocusInfo>(FOCUS)) };
    }
  }
  throw new Error(`Tab did not reach ${target}`);
}

const DENY = 'e.matches("button") && e.innerText.trim()==="Deny"';
const TARGETS: Record<string, string> = {
  "01-sign-in": 'e.matches("input")',
  "02-chat": `e.matches('button[aria-label="Work"]')`,
  "03-approval": DENY,
  "04-desk": `e.matches('button[aria-label="Filter Desk"]')`,
  "05-agenda": `e.matches('button[aria-label="Filter by Bot"]')`,
  "07-new-group": `e.matches('[role="dialog"] [role="checkbox"]')`,
  "08-tasks": `e.matches('button[aria-label="New task"]')`,
  "12-profile": `e.matches('[data-slot="right-panel"] button')`,
  "14-not-found": `e.matches("a,button")`,
};
const SETTINGS_CONTROL = `e.matches('[data-testid="settings"] > section > div :is(button,input,textarea,[role="button"])')`;
const VISIBLE = {
  visible: true,
  inView: true,
  hidden: false,
  indicator: expect.stringMatching(/^(outline|ring|caret)$/),
};

// The browser must expose a name for each interactive control, including icon buttons.
async function audit({ id, path, ready }: (typeof RELEASE_PAGES)[number]) {
  if (id !== "01-sign-in") await surface.go(path);
  await until(surface, ready, 20000);
  await surface.js("document.fonts.ready.then(()=>true)");
  await new Promise((resolve) => setTimeout(resolve, 400));
  const focus = await tabTo(TARGETS[id] ?? SETTINGS_CONTROL);
  const controls = await surface.controls();
  if (out) {
    writeFileSync(join(out, id + ".png"), Buffer.from(await surface.screenshot(), "base64"));
    writeFileSync(join(out, id + ".json"), JSON.stringify({ browser: surface.browser, focus, controls }));
  }
  return { focus, controls };
}

it.each(RELEASE_PAGES)("Tab shows focus and controls have names on $id", async (page) => {
  const { id } = page;
  const { focus, controls } = id === "01-sign-in" ? signIn : await audit(page);
  expect.soft(focus, id).toMatchObject(VISIBLE);
  expect.soft(controls.count, id).toBeGreaterThan(0);
  expect.soft(controls.unnamed, id).toEqual([]);
});

it.each([
  ["02-chat", "Reply", '[data-slot="message-actions"][aria-label="Reply"]'],
  ["02-chat", "Composer", '[data-slot="composer"] [contenteditable="true"]'],
  ["03-approval", "Your message", '[data-slot="message-actions"][aria-label="Your message"]'],
  ["03-approval", "Composer", '[data-slot="composer"] [contenteditable="true"]'],
  ["12-profile", "Reply", '[data-slot="message-actions"][aria-label="Reply"]'],
  ["12-profile", "Composer", '[data-slot="composer"] [contenteditable="true"]'],
  ["18-usage", "Usage panel", '[data-slot="tabs-content"]:not([hidden])'],
])("Tab shows focus on %s at %s", async (id, label, selector) => {
  const page = RELEASE_PAGES.find((item) => item.id === id)!;
  await surface.go(page.path);
  await until(surface, page.ready);
  if (label === "Reply") await until(surface, `!!document.querySelector(${JSON.stringify(selector)})`);
  const focus = await tabTo(`e.matches(${JSON.stringify(selector)})`);
  if (out) writeFileSync(join(out, id + "-" + label + ".png"), Buffer.from(await surface.screenshot(), "base64"));
  expect(focus).toMatchObject(VISIBLE);
});

it.each([
  { trigger: "New Bot, Group or Channel", popup: '[role="menu"]' },
  { trigger: "Settings", popup: '[data-testid="settings"]' },
  { trigger: "Work", popup: '[data-slot="right-panel"]' },
])("Enter opens $trigger and Escape restores its focus", async ({ trigger, popup }) => {
  const chat = RELEASE_PAGES[1];
  await surface.go(chat.path);
  await until(surface, chat.ready);
  const button = `document.querySelector('button[aria-label="${trigger}"]')`;
  const layer = `document.querySelector('${popup}')`;
  await until(surface, `!!${button} && !${layer}`);
  expect(await tabTo(`e===${button}`)).toMatchObject(VISIBLE);
  await surface.enter();
  await until(surface, `${layer}?.contains(document.activeElement)`, 5000);
  await surface.key("Escape");
  await until(
    surface,
    `!${layer} && document.activeElement === ${button} && ${button}.matches(":focus-visible")`,
    5000,
  );
});

it("Enter denies an Approval and a status gives the answer from the server", async () => {
  const approval = RELEASE_PAGES[2];
  await surface.go(approval.path);
  const deny = `[...document.querySelectorAll("button")].find(e=>e.innerText.trim()==="Deny")`;
  await until(surface, `!!(${deny})`);
  expect(await tabTo(DENY)).toMatchObject(VISIBLE);
  await surface.enter();
  await until(
    surface,
    `[...document.querySelectorAll('[role="status"]')].some(e=>e.innerText.includes("You denied · Nothing was sent"))`,
    15000,
  );
});

it("keeps the focused draft and saved theme through M19 style rollback", async () => {
  const chat = RELEASE_PAGES[1];
  await surface.go(chat.path);
  await until(surface, chat.ready);
  const theme = (await studio.api.me()).user.theme;
  const accent = 'getComputedStyle(document.documentElement).getPropertyValue("--accent").trim()';
  const initial = await surface.js<string>(accent);
  const css = readFileSync(new URL("./m19-theme.css", import.meta.url), "utf8");
  const editor = '[data-slot="composer"] [contenteditable="true"]';
  await tabTo(`e.matches('${editor}')`);
  const draft = "Keep this draft during rollback";
  await surface.type(editor, draft);
  const kept = `document.activeElement.matches('${editor}') && document.activeElement.textContent.includes("${draft}")`;
  await until(surface, kept);
  await surface.js(`(() => {
    const sheet=document.createElement("style");
    sheet.id="m19-theme";
    sheet.textContent=${JSON.stringify(css)};
    document.head.append(sheet);
    return true;
  })()`);
  try {
    await until(
      surface,
      `${accent} === (document.documentElement.classList.contains("dark") ? "#262626" : "#ebebeb")`,
      5000,
    );
    expect(await surface.js(kept)).toBe(true);
    expect((await studio.api.me()).user.theme).toBe(theme);
  } finally {
    await surface.js('((document.getElementById("m19-theme")?.remove()),true)');
  }
  await until(surface, `${accent} === ${JSON.stringify(initial)}`, 5000);
  expect(await surface.js(kept)).toBe(true);
  expect((await studio.api.me()).user.theme).toBe(theme);
});

it.each(["forced", "more"] as const)(
  "shows a solid outline on every sidebar control with %s contrast",
  async (mode) => {
    if (!surface.emulateContrast) return;
    const chat = RELEASE_PAGES[1];
    await surface.go(chat.path);
    await until(surface, chat.ready);
    await surface.emulateContrast(mode);
    try {
      expect(
        await surface.js<boolean>(
          `matchMedia("(${mode === "forced" ? "forced-colors: active" : "prefers-contrast: more"})").matches`,
        ),
      ).toBe(true);
      const bodyBg = await surface.js<string>("getComputedStyle(document.body).backgroundColor");
      const selectors = [
        'button[aria-label="Hide sidebar"]',
        '[data-slot="sidebar-destination"][aria-current="page"]',
        '[data-slot="sidebar-destination"][aria-label^="Desk"]',
        '[data-slot="sidebar-search"]',
        'button[aria-label="New Bot, Group or Channel"]',
        '[data-slot="sidebar-row"][aria-current="page"]',
        '[data-slot="sidebar-row"]:not([aria-current="page"])',
        '[data-slot="connect-apps"]',
        'button[aria-label="Account menu"]',
        'button[aria-label="Usage"]',
        'button[aria-label="Settings"]',
      ];
      for (const selector of selectors) {
        const focus = await tabTo(`e.matches(${JSON.stringify(selector)})`);
        expect.soft(focus, selector).toMatchObject({ ...VISIBLE, indicator: "outline" });
        expect.soft(focus.outlineWidth, selector).toBeGreaterThanOrEqual(2);
        expect.soft(focus.outlineColor, selector).not.toBe(bodyBg);
      }
    } finally {
      await surface.emulateContrast("default");
    }
  },
);

it("uses the foreground and semibold text for the active destination", async () => {
  const chat = RELEASE_PAGES[1];
  await surface.go(chat.path);
  await until(surface, chat.ready);
  const target = 'document.querySelector(\'[data-slot="sidebar-destination"][aria-current="page"]\')';
  await until(surface, "!!" + target);
  const dark = await surface.js<boolean>('document.documentElement.classList.contains("dark")');
  try {
    for (const theme of ["light", "dark"]) {
      await surface.js(`document.documentElement.classList.toggle("dark", ${theme === "dark"})`);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect.soft(await surface.js(`getComputedStyle(${target}).fontWeight`), theme).toBe("600");
      expect
        .soft(await surface.js(`getComputedStyle(${target}).color`), theme)
        .toBe(await surface.js("getComputedStyle(document.body).color"));
    }
  } finally {
    await surface.js(`document.documentElement.classList.toggle("dark", ${dark})`);
  }
});

it("keeps read conversation titles semibold", async () => {
  const chat = RELEASE_PAGES[1];
  await surface.go(chat.path);
  await until(surface, chat.ready);
  const row = '[data-slot="sidebar-row"][aria-current="page"]:not([aria-label])';
  await until(surface, `!!document.querySelector('${row}')`);
  expect(await surface.js(`getComputedStyle(document.querySelector('${row} .truncate')).fontWeight`)).toBe("600");
});

it("uses surface corners on the active conversation", async () => {
  const chat = RELEASE_PAGES[1];
  await surface.go(chat.path);
  await until(surface, chat.ready);
  const row = '[data-slot="sidebar-row"][aria-current="page"]';
  await until(surface, `!!document.querySelector('${row}')`);
  expect(await surface.js(`getComputedStyle(document.querySelector('${row}')).borderRadius`)).toBe("12px");
});

it("aligns the web Sidebar search, first conversation and account controls", async () => {
  const chat = RELEASE_PAGES[1];
  await surface.go(chat.path);
  await until(surface, chat.ready);
  // The Sidebar loads apart from the chat.
  await until(
    surface,
    `[...document.querySelectorAll('[data-slot="sidebar-row"]')].some(r => r.querySelectorAll(".truncate").length === 2)`,
  );
  const layout = await surface.js<number[]>(`(() => {
    const rect = selector => document.querySelector(selector).getBoundingClientRect();
    const search = rect('[data-slot="sidebar-search"]');
    const row = rect('[data-slot="sidebar-row"]');
    const previewRow = [...document.querySelectorAll('[data-slot="sidebar-row"]')].find(
      item => item.querySelectorAll(".truncate").length === 2
    );
    const lines = previewRow.querySelectorAll(".truncate");
    const top = previewRow.getBoundingClientRect().y;
    return [search.y, search.width, row.y, row.width, row.height,
      lines[0].getBoundingClientRect().y - top, lines[1].getBoundingClientRect().y - top,
      innerHeight - rect('[data-slot="connect-apps"]').bottom];
  })()`);
  expect(layout).toEqual([108, 232, 194, 282, 60, 9, 31, 66]);
});
