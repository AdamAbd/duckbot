import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { Studio } from "./screens/studio";
import { startServers, type Servers } from "./servers";

/**
 * A long reply shows while it arrives (#141). The page counts the different text lengths of the
 * reply after each DOM change, so the speed of the machine does not change the result.
 */

const BOT = "research-bot";
const SENTENCE = "The team compared three project tools and wrote a short note about each one.";
const END = "End of the sample reply.";
const sample = (name: string, sentences: number) =>
  `Sample ${name}. ${Array.from({ length: sentences }, () => SENTENCE).join(" ")} ${END}`;

let servers: Servers;
let studio: Studio;

/** From now on, count the text lengths of the reply to `text`, and keep a text that is not its start. */
const watch = (name: string, text: string) =>
  studio.browser.js(`(() => {
    performance.clearResourceTimings();
    const lengths = new Set();
    const full = ${JSON.stringify(`Echo: ${text}`)};
    let wrong = null;
    window.__reply = { text: "", steps: 0, wrong };
    const look = () => {
      const replies = [...document.querySelectorAll('[data-slot="bot-markdown"]')]
        .map((e) => e.textContent.trim())
        .filter((t) => t.startsWith("Echo: Sample ${name}."));
      const text = replies.at(-1);
      if (replies.length > 1 || (lengths.size && !text)) wrong ??= "Duplicate or missing reply";
      if (!text) { window.__reply.wrong = wrong; return; }
      lengths.add(text.length);
      if (!full.startsWith(text)) wrong ??= text;
      window.__reply = { text, steps: lengths.size, wrong };
    };
    look();
    new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true });
    return true;
  })()`);
const reply = () => studio.browser.js<{ text: string; steps: number; wrong: string | null }>("window.__reply");
const openChat = () => {
  studio.browser.open(`${servers.webUrl}/chat/${BOT}`);
  studio.browser.waitFor(`!!document.querySelector('[contenteditable="true"]')`, 60_000);
};
const waitForEnd = () => studio.browser.waitFor(`window.__reply.text.endsWith(${JSON.stringify(END)})`, 90_000);

beforeAll(async () => {
  servers = await startServers({ webPort: 3151, emulatePort: 4151, fakePort: 4251 });
  studio = new Studio(servers, []);
  await studio.signUp();
  await studio.seedBots();
  studio.signIn();
});

afterAll(() => {
  // This also stops the servers.
  if (studio) studio.close();
  else servers?.stop();
});

describe("a long reply in Chrome", { timeout: 240_000 }, () => {
  it("shows in many steps for a message from a second session", async () => {
    const text = sample("second", 80);
    openChat();
    // The Sidebar loads Desk and Usage after the chat. Count only what the reply causes.
    studio.browser
      .waitFor(`["/messages","/turns","/coding-runs","/approvals","/settings","/models","/desk","/usage"].every(end =>
      performance.getEntriesByType("resource").some(e=>new URL(e.name).pathname.endsWith(end)))`);
    watch("second", text);
    await studio.send(BOT, text);
    const list = `document.querySelector('main [data-slot="message-scroller-viewport"]')`;
    studio.browser.waitFor("window.__reply.steps > 1");
    studio.browser.js(`(() => {
      ${list}.dispatchEvent(new WheelEvent("wheel", { deltaY: -300, bubbles: true }));
      ${list}.scrollTop = 40;
      return true;
    })()`);
    waitForEnd();
    studio.browser.waitFor(`!document.querySelector('button[aria-label="Stop"]')`);
    const requests = studio.browser.js<string[]>(`(async () => {
      await new Promise(resolve => setTimeout(resolve, 750));
      return performance.getEntriesByType("resource").map(e => new URL(e.name).pathname)
        .filter(p => p.startsWith("/api/"));
    })()`);
    console.info("Second device Turn", requests);
    expect(requests.filter((path) => !path.endsWith("/read"))).toEqual([]);
    expect(requests.length).toBeLessThanOrEqual(1);
    expect(Math.abs(studio.browser.js<number>(`${list}.scrollTop`) - 40)).toBeLessThan(3);
    expect(reply().text).toBe(`Echo: ${text}`);
    expect(reply().wrong).toBeNull();
    expect(reply().steps).toBeGreaterThan(5);
  });

  it("shows in many steps for a message from this tab", () => {
    const text = sample("own", 80);
    openChat();
    watch("own", text);
    studio.browser.click('[contenteditable="true"]');
    // One insert: typing thousands of keys takes too long.
    studio.browser.js(`document.execCommand("insertText", false, ${JSON.stringify(text)})`);
    studio.browser.press("Enter");
    waitForEnd();
    expect(reply().text).toBe(`Echo: ${text}`);
    expect(reply().wrong).toBeNull();
    expect(reply().steps).toBeGreaterThan(5);
  });

  it("continues without duplicates after a reload", async () => {
    const text = sample("reload", 400);
    openChat();
    watch("reload", text);
    await studio.send(BOT, text);
    studio.browser.waitFor("window.__reply.steps > 1");
    expect(reply().text.endsWith(END)).toBe(false);
    openChat();
    watch("reload", text);
    waitForEnd();
    expect(reply().text).toBe(`Echo: ${text}`);
    expect(reply().wrong).toBeNull();
    expect(reply().steps).toBeGreaterThan(5);
  });
});
