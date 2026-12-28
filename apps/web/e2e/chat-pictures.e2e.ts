import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import type { Browser } from "./f1-browser";
import { Studio } from "./screens/studio";
import { startServers, type Servers } from "./servers";

/** The User sees a sent picture, opens it large, copies it, and downloads it (#214). */

const SHOTS = process.env["PICTURES_SHOTS"] ?? join(process.env["TMPDIR"] ?? "/tmp", "duckbot-pictures-shots");
const BOT = "research-bot";
const THREAD = '[data-slot="message-scroller-viewport"]';
const TILES = `${THREAD} [data-slot="attachment-tile"]`;
const LARGE = '[data-slot="large-picture"]';

let servers: Servers;
let studio: Studio;
let a: Browser;

const go = (bot: string) => {
  a.js(`(history.pushState({}, "", "/chat/${bot}"), true)`);
  a.waitFor(`location.pathname === "/chat/${bot}" && !!document.querySelector('[contenteditable="true"]')`, 60_000);
};
/** Each picture request waits until `release()`. The page must be new, because the application keeps the pictures. */
const holdPictures = () =>
  a.js(`(() => {
    const get = window.fetch;
    const held = [];
    window.release = () => { window.fetch = get; for (const next of held.splice(0)) next(); return true; };
    window.heldPictures = held;
    window.pictureUrls = [];
    window.fetch = (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.includes("/attachments?id=")) return get(input, init);
      window.pictureUrls.push(url);
      return new Promise((resolve) => held.push(resolve)).then(() => get(input, init));
    };
    return true;
  })()`);
const box = (selector: string) =>
  a.js<number[][]>(
    `[...document.querySelectorAll(${JSON.stringify(selector)})].map((e) => e.getBoundingClientRect()).map((r) => [r.x, r.y, r.width, r.height].map(Math.round))`,
  );
/** The place of each tile and bubble, and the height of the thread. */
const layout = () => ({
  boxes: box(`${TILES}, ${THREAD} [data-slot="bubble"]`),
  height: a.js<number>(`document.querySelector('${THREAD}').scrollHeight`),
});

beforeAll(async () => {
  mkdirSync(SHOTS, { recursive: true });
  servers = await startServers({ webPort: 3162, emulatePort: 4162, fakePort: 4262 });
  studio = new Studio(servers, []);
  await studio.signUp();
  await studio.seedBots();
  studio.signIn();
  a = studio.browser;
}, 240_000);

afterAll(() => {
  if (studio) studio.close();
  else servers?.stop();
});

describe("pictures in the chat", { timeout: 240_000 }, () => {
  it("shows sent pictures, and the chat does not move while they load", () => {
    go(BOT);
    a.js(`(async () => {
      const picture = async (name, type, width, height) => {
        const canvas = Object.assign(document.createElement("canvas"), { width, height });
        const draw = canvas.getContext("2d");
        draw.fillStyle = "#e9b9ac"; draw.fillRect(0, 0, width, height);
        draw.fillStyle = "#fff1e4"; draw.arc(width * 0.7, height * 0.3, height * 0.15, 0, 7); draw.fill();
        return new File([await new Promise((done) => canvas.toBlob(done, type))], name, { type });
      };
      const dataTransfer = new DataTransfer();
      for (const file of [await picture("cover.png", "image/png", 900, 600), await picture("small.webp", "image/webp", 120, 200)])
        dataTransfer.items.add(file);
      for (const type of ["dragenter", "dragover", "drop"])
        document.querySelector("main").dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
      return true;
    })()`);
    a.waitFor(
      `document.querySelectorAll('[data-slot="composer"] [data-slot="attachment-tile"][data-file-state="idle"]').length === 2`,
      30_000,
    );
    a.typeInComposer("Two pictures");
    a.press("Enter");
    a.waitFor(`document.querySelectorAll('${TILES} img').length === 2`, 30_000);
    // The Turn ends, so the layout below stays the same.
    a.waitFor(
      `document.querySelector('${THREAD}').innerText.includes("Echo:") && !document.querySelector('button[aria-label="Stop"]')`,
      60_000,
    );

    a.open(`${servers.webUrl}/desk`);
    a.waitFor(
      `location.pathname === "/desk" && !!document.querySelector('a[href="/chat/${BOT}"], [data-slot="app-sidebar"]')`,
    );
    holdPictures();
    go(BOT);
    a.waitFor(`window.heldPictures.length === 2 && document.querySelectorAll('${TILES}').length === 2`, 30_000);
    a.waitFor(`document.querySelector('${THREAD}').innerText.includes("Echo:")`, 30_000);
    execFileSync("sleep", ["1"]);
    const before = layout();
    expect(before.boxes.slice(0, 2).map(([, , width, height]) => [width, height])).toEqual([
      [64, 64],
      [64, 64],
    ]);
    a.js("window.release()");
    a.waitFor(`document.querySelectorAll('${TILES} img').length === 2`, 30_000);
    expect(layout()).toEqual(before);
    a.screenshot(join(SHOTS, "tiles.png"));
  });

  it("opens a picture large with the keyboard, copies and downloads it, and gives the focus back", () => {
    const open = (name: string) => {
      a.js(`(document.querySelector('${THREAD} button[aria-label="Open ${name}"]').focus(), true)`);
      a.press("Enter");
      a.waitFor(`document.querySelector('${LARGE} img')?.naturalWidth > 0`);
      // The opening animation ends.
      execFileSync("sleep", ["0.5"]);
    };
    open("cover.png");
    expect(a.js(`document.querySelector('[role="dialog"]').getAttribute("aria-labelledby") !== null`)).toBe(true);
    expect(box(LARGE)).toEqual([[270, 150, 900, 600]]);
    expect(box(`${LARGE} img`)).toEqual([[270, 150, 900, 600]]);
    a.screenshot(join(SHOTS, "large.png"));
    // Watch the real copy and the real link.
    a.js(`(() => {
      const write = navigator.clipboard.write.bind(navigator.clipboard);
      navigator.clipboard.write = async (items) => {
        window.copied = await (await items[0].getType("image/png")).slice(0, 8).text();
        return write(items);
      };
      HTMLAnchorElement.prototype.click = function () { window.saved = [this.download, this.href.slice(0, 5)].join(); };
      return true;
    })()`);
    a.click('button[aria-label="Download cover.png"]');
    a.waitFor(`window.saved === "cover.png,blob:"`);
    a.click('button[aria-label="Copy cover.png"]');
    a.waitFor(`window.copied?.slice(1, 4) === "PNG"`);
    a.waitText("Copied");
    a.press("Escape");
    a.waitFor(`!document.querySelector('[data-slot="file-preview"]')`);
    a.waitFor(`document.activeElement?.getAttribute("aria-label") === "Open cover.png"`);

    // A small picture keeps its size. WebP goes to the clipboard as PNG.
    open("small.webp");
    expect(box(LARGE).map((b) => b.slice(2))).toEqual([[120, 200]]);
    a.js("(window.copied = undefined, true)");
    a.click('button[aria-label="Copy small.webp"]');
    a.waitFor(`window.copied?.slice(1, 4) === "PNG"`);
    a.clickButton("Close");
    a.waitFor(`!document.querySelector('[data-slot="file-preview"]')`);
  });

  it("says that a picture is gone, and the chat does not move", async () => {
    // The page is still the one of the first test, which asked for the pictures in the order of the tiles.
    const id = a.js<string>(`new URL(window.pictureUrls[0], location.href).searchParams.get("id")`);
    await studio.api.removeChatFile(BOT, id);
    a.open(`${servers.webUrl}/desk`);
    a.waitFor(`location.pathname === "/desk" && !!document.querySelector('[data-slot="app-sidebar"]')`);
    holdPictures();
    go(BOT);
    a.waitFor(`window.heldPictures.length === 2`, 30_000);
    execFileSync("sleep", ["1"]);
    const before = layout();
    a.js("window.release()");
    a.waitFor(`document.querySelector('${TILES}').innerText.includes("Not available")`, 30_000);
    expect(layout()).toEqual(before);
    a.clickButton("Open cover.png");
    a.waitText("This file isn't available anymore.");
    a.screenshot(join(SHOTS, "gone.png"));
  });
});
