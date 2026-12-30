import { mkdirSync, writeFileSync } from "node:fs";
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

const FOCUS = `(() => {
  const e = document.activeElement;
  const r = e.getBoundingClientRect();
  return {tag:e.tagName,slot:e.dataset.slot,visible:e.matches(":focus-visible"),
    inView: r.height > 0 && r.width > 0 && r.left < innerWidth && r.top < innerHeight && r.bottom > 0 && r.right > 0,
    hidden: !!e.closest('[inert],[aria-hidden="true"]')};
})()`;

// The browser must expose a name for each interactive control, including icon buttons.
async function audit({ id, path, ready }: (typeof RELEASE_PAGES)[number]) {
  if (id !== "01-sign-in") await surface.go(path);
  await until(surface, ready, 20000);
  await surface.js("document.fonts.ready.then(()=>true)");
  await new Promise((resolve) => setTimeout(resolve, 400));
  await surface.key("Tab");
  await surface.js("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))");
  const focus = await surface.js(FOCUS);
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
  expect.soft(focus, id).toMatchObject({ visible: true, inView: true, hidden: false });
  expect.soft(controls.count, id).toBeGreaterThan(0);
  expect.soft(controls.unnamed, id).toEqual([]);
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
  await surface.js(`(${button}.focus(),true)`);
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
  await surface.js(`(${deny}.focus(),true)`);
  await surface.enter();
  await until(
    surface,
    `[...document.querySelectorAll('[role="status"]')].some(e=>e.innerText.includes("You denied · Nothing was sent"))`,
    15000,
  );
});
