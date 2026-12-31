import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";
import { startServers } from "./servers";
import { Studio, until } from "./screens/studio";
import { RELEASE_PAGES } from "./release-pages";

let studio: Studio;
const shots = process.env["RELEASE_SHOTS"];
beforeAll(async () => {
  const servers = await startServers({ webPort: 3672, emulatePort: 4672, fakePort: 4673 });
  studio = new Studio(servers, []);
  await studio.signUp();
  await studio.seedBots();
  await studio.send("research-bot", "/send dana@example.com The launch moves to Friday");
  await until(async () => (await studio.api.listApprovals("research-bot", "pending"))[0]);
  if (shots) mkdirSync(shots, { recursive: true });
});
afterAll(() => studio?.close());

// Bring each control into view. This includes controls below the fold and in horizontal tab lists.
const unreachable = `(() => {
  const problems = [];
  const root = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].filter(e => __visible(e) && !e.closest('[inert]')).at(-1) ?? document;
  if (document.documentElement.scrollWidth > innerWidth + 1) problems.push("page width " + document.documentElement.scrollWidth);
  const controls = root.querySelectorAll('button, a[href], input, textarea, [role=combobox], [role=button], [contenteditable=true]');
  let count = 0;
  for (const el of controls) {
    const style = getComputedStyle(el);
    if (!__visible(el) || style.visibility !== "visible" || style.pointerEvents === "none" ||
        el.closest('[inert], [aria-hidden="true"]') || el.matches(':disabled') || el.offsetWidth <= 1 || el.offsetHeight <= 1) continue;
    count++;
    el.scrollIntoView({block:"nearest", inline:"nearest", behavior:"instant"});
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    if(r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1 || !el.contains(top)) {
      problems.push([__name(el).slice(0,48) || el.tagName, Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height), top?.tagName]);
    }
  }
  if (!count) problems.push("No visible controls");
  return problems;
})()`;

it.each([
  { width: 1440, height: 900, zoom: 1 },
  { width: 390, height: 844, zoom: 1 },
  { width: 1440, height: 900, zoom: 2 },
])(
  "checks each feature group at $width × $height and zoom $zoom",
  ({ width, height, zoom }) => {
    const b = studio.browser;
    // Each case gets a new profile. Zoom and the signed-in session stay inside that profile.
    const profile = mkdtempSync(join(tmpdir(), "duckbot-zoom-"));
    try {
      vi.stubEnv("AGENT_BROWSER_PROFILE", profile);
      if (zoom === 2) {
        const flags = [process.env.AGENT_BROWSER_ARGS, "--force-prefers-reduced-motion"].filter(Boolean).join(",");
        vi.stubEnv("AGENT_BROWSER_ARGS", flags);
      }
      b.viewport(width, height);
      if (zoom === 2) {
        b.open("chrome://settings/appearance");
        b.js("Promise.resolve(chrome.settingsPrivate.setDefaultZoom(2)).then(()=>true)");
      }
      for (const { id, path, ready } of RELEASE_PAGES) {
        const label = `${id}-${width}-${zoom}x`;
        b.open(studio.servers.webUrl + path);
        b.waitFor(ready, 60_000);
        b.js(
          "document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => r(true)))).then(() => Promise.race([Promise.all(document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}))), new Promise(r => setTimeout(r, 500))])).then(() => new Promise(r => requestAnimationFrame(() => r(true))))",
        );
        // Page zoom changes the layout viewport and pixel ratio. Pinch zoom only changes the visual viewport.
        expect(b.js("[innerWidth,innerHeight,devicePixelRatio,visualViewport.scale]"), label).toEqual([
          width / zoom,
          height / zoom,
          zoom,
          1,
        ]);
        if (shots) b.screenshot(join(shots, label + ".png"));
        expect.soft(b.js(unreachable), label).toEqual([]);
        if (id === "11-apps" && zoom === 2) {
          expect(b.js("matchMedia('(prefers-reduced-motion: reduce)').matches")).toBe(true);
          expect(b.js("getComputedStyle(document.querySelector('[data-slot=catalog-track]')).animationName")).toBe(
            "none",
          );
        }
        if (id === "01-sign-in") studio.signIn();
      }
    } finally {
      b.close();
      vi.unstubAllEnvs();
      rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
    }
  },
  200_000,
);
