import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { startServers } from "./servers";
import { Studio, COS, hasText } from "./screens/studio";

let studio: Studio;
beforeAll(async () => {
  const servers = await startServers({
    webPort: 3632,
    emulatePort: 4632,
    fakePort: 4633,
    env: { ACCOUNT_DELETION: "on" },
  });
  studio = new Studio(servers, []);
  await studio.signUp();
  await studio.seedBots();
  studio.browser.open(servers.webUrl + "/sign-in");
  studio.browser.waitText("Sign in to Duck Bot", 60000);
});
afterAll(() => studio?.close());

it("01 K1 keeps the headline on two lines and the duck in view", () => {
  const b = studio.browser;
  b.js("document.fonts.ready.then(()=>true)");
  const panel = "document.querySelector('[data-slot=\"brand-panel\"]')";
  expect(b.js(`${panel}.offsetWidth`)).toBe(708);
  expect(b.js(`Math.round(document.querySelector('[data-slot="auth-card"]').getBoundingClientRect().x)`)).toBe(878);
  expect
    .soft(
      b.js<number>(
        `(()=>{const p=${panel}.querySelector("p");return (p.clientHeight-parseFloat(getComputedStyle(p).paddingTop))/parseFloat(getComputedStyle(p).lineHeight)})()`,
      ),
    )
    .toBe(2);
  for (const [width, height] of [
    [768, 1024],
    [900, 600],
    [1024, 768],
  ] as const) {
    b.resize(width, height);
    b.waitFor(`${panel}.querySelector("img")?.naturalWidth > 0`);
    const visible = b.js<[number, number]>(
      `(()=>{const p=${panel}.getBoundingClientRect(),d=${panel}.querySelector("img").getBoundingClientRect();return [Math.min(p.right,d.right)-Math.max(p.left,d.left), Math.min(p.bottom,d.bottom)-Math.max(p.top,d.top)].map((n,i)=>n/(i?d.height:d.width))})()`,
    );
    // The top 15% of the mirrored duck is transparent.
    const gap = b.js<number>(
      `(()=>{const p=${panel},d=p.querySelector("img").getBoundingClientRect();return d.top+d.height*0.15-p.querySelector("p").getBoundingClientRect().bottom})()`,
    );
    expect.soft(gap, `Headline clearance at ${width}`).toBeGreaterThan(8);
    expect.soft(visible[0], `K1 at ${width}`).toBeGreaterThan(0.58);
    expect.soft(visible[1], `K1 height at ${width}`).toBeGreaterThan(0.5);
  }
  b.viewport(1440, 900);
});

it("05 E1 centers the empty agenda and 09 G64 keeps the confirmation size", async () => {
  studio.browser.viewport(1440, 900);
  studio.signIn();
  const b = studio.browser;
  b.open(studio.servers.webUrl + "/routines");
  await studio.see(hasText("No routines yet"));
  const center = b.js<number>(
    `(()=>{const r=document.querySelector('[data-slot="empty-header"]').getBoundingClientRect();return r.y+r.height/2})()`,
  );
  expect.soft(Math.abs(center - 460), "E1 vertical center at 1440 × 900").toBeLessThan(6);
  b.open(studio.servers.webUrl + `/chat/${COS}?settings=account`);
  await studio.see(hasText("Delete account"));
  const trigger = `[...document.querySelectorAll('button,[role="button"]')].find(e => e.innerText.startsWith("Delete account"))`;
  b.waitFor(`!!(${trigger})`);
  b.js(`(${trigger}.focus(),true)`);
  b.press("Enter");
  await studio.see(hasText("What goes away"));
  const dialog = `[...document.querySelectorAll('[data-slot="dialog-content"]')].find(e => e.innerText.includes("What goes away"))`;
  b.waitFor(`${dialog}?.getAnimations().length===0`);
  const box = b.js<number[]>(`(()=>{const e=${dialog};return [e.offsetWidth,e.offsetHeight]})()`);
  expect(box).toEqual([440, 408]);
  // Tab from Close uses a focus guard. Base UI moves focus to the first action on the next frame.
  const inside = `${dialog}.contains(document.activeElement)`;
  b.waitFor(inside, 3_000);
  const name = () => b.js<string>("document.activeElement.textContent.trim()");
  const order = ["Download first", "Continue", "Close"];
  const start = order.indexOf(name());
  expect(start).toBeGreaterThanOrEqual(0);
  for (let step = 1; step <= order.length; step++) {
    b.press("Tab");
    b.waitFor(inside, 3_000);
    expect(name()).toBe(order[(start + step) % order.length]);
    expect(b.js(`document.activeElement.matches(":focus-visible")`)).toBe(true);
  }
  b.press("Escape");
  b.waitFor(`!(${dialog})`);
  b.waitFor(`document.activeElement === ${trigger}`);
});

it("05 X5 and 08 X4 center recovery actions below the Top Bar", async () => {
  const b = studio.browser;
  b.viewport(1440, 900);
  if (b.js('location.pathname === "/sign-in"')) studio.signIn();
  for (const [path, label] of [
    [`/routines?routine=rtn_missing&rbot=${COS}`, "Back to routines"],
    ["/tasks?task=task_missing", "Back to tasks"],
  ] as const) {
    b.open(studio.servers.webUrl + path);
    await studio.see(hasText(label));
    const center = b.js<number>(
      `(() => { const r = document.querySelector('[data-slot="empty"]').getBoundingClientRect(); return r.y + r.height / 2 })()`,
    );
    expect.soft(Math.abs(center - 481), label).toBeLessThanOrEqual(2);
  }
});
