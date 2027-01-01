import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { Studio } from "./screens/studio";
import { startServers } from "./servers";

it("keeps plain Task choices at the right edge and exposes them to the keyboard", async () => {
  const servers = await startServers({ webPort: 3793, emulatePort: 4793, fakePort: 4794 });
  const studio = new Studio(servers, []);
  const b = studio.browser;
  const out = process.env["TASK_SHOTS"];
  try {
    await studio.signUp();
    await studio.seedBots();
    studio.signIn();
    for (const width of [1440, 390]) {
      b.viewport(width, width === 1440 ? 900 : 844);
      b.open(servers.webUrl + "/tasks");
      b.clickButton("New task");
      b.waitFor('!!document.querySelector("#task-title")');
      b.fill("#task-title", "Review launch copy");
      for (const theme of ["light", "dark"] as const) {
        b.colorScheme(theme);
        b.waitFor('document.documentElement.classList.contains("dark")===' + String(theme === "dark"));
        b.js("new Promise(resolve=>setTimeout(()=>resolve(true),500))");
        if (out) {
          mkdirSync(out, { recursive: true });
          const file = join(out, width + "-" + theme);
          b.screenshot(file + ".png");
          writeFileSync(
            file + ".json",
            JSON.stringify(
              b.js(
                `[...document.querySelectorAll('[role=dialog],[role=dialog] *')].filter(e=>e.offsetWidth).map(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e),t=document.createRange();t.selectNodeContents(e);return [e.innerText?.slice(0,32),r.x,r.y,r.width,r.height,s.fontSize,s.fontWeight,s.color,s.padding,s.gap,s.borderRadius,t.getBoundingClientRect().width]})`,
              ),
            ),
          );
        }
        if (width === 1440)
          expect(
            b.js(
              `(()=>{const r=document.querySelector('[role=dialog]').getBoundingClientRect();return [r.width,r.height]})()`,
            ),
          ).toEqual([440, 288]);
        expect(
          b.js(
            `[...document.querySelectorAll('[role=dialog] [role=combobox]')].map(e=>[e.getAttribute('aria-label'),e.innerText.trim(),getComputedStyle(e).borderWidth,Math.round(document.querySelector('#task-title').getBoundingClientRect().right-e.getBoundingClientRect().right)])`,
          ),
        ).toEqual([
          ["Bot", "Chief of Staff", "0px", 0],
          ["Status", "To do", "0px", 0],
        ]);
      }
      for (const [label, choice] of [
        ["Bot", "Research Bot"],
        ["Status", "Blocked"],
      ] as const) {
        const control = `document.querySelector('[role=dialog] [aria-label="${label}"]')`;
        b.js(`${control}.focus() || true`);
        b.press("Enter");
        b.waitFor(`${control}.getAttribute('aria-expanded')==='true'`);
        const options = "[...document.querySelectorAll('[data-open] [role=option]')]";
        b.waitFor(`${options}.some(e=>e.innerText.trim()==="${choice}")`);
        const index = b.js<number>(`${options}.findIndex(e=>e.innerText.trim()==="${choice}")`);
        b.press("Home");
        for (let step = 0; step < index; step++) b.press("ArrowDown");
        b.press("Enter");
        b.waitFor(`${control}.getAttribute('aria-expanded')!=='true' && document.activeElement===${control}`);
        expect(b.js(`${control}.innerText`)).toBe(choice);
        expect(b.js(`${control}.matches(':focus-visible')`)).toBe(true);
      }
    }
  } finally {
    studio.close();
  }
}, 90000);
