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

/** Count the text lengths of the reply to `sample(name)` from now on. */
const watch = (name: string) =>
  studio.browser.js(`(() => {
    const lengths = new Set();
    window.__reply = { text: "", steps: 0 };
    const look = () => {
      const text = [...document.querySelectorAll('[data-slot="bot-markdown"]')]
        .map((e) => e.textContent.trim())
        .findLast((t) => t.startsWith("Echo: Sample ${name}."));
      if (!text) return;
      lengths.add(text.length);
      window.__reply = { text, steps: lengths.size };
    };
    look();
    new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true });
    return true;
  })()`);
const reply = () => studio.browser.js<{ text: string; steps: number }>("window.__reply");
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

describe("a long reply in Chrome", () => {
  it("shows in many steps for a message from a second session", async () => {
    openChat();
    watch("second");
    await studio.send(BOT, sample("second", 80));
    waitForEnd();
    expect(reply().text).toBe(`Echo: ${sample("second", 80)}`);
    expect(reply().steps).toBeGreaterThan(5);
  });

  it("shows in many steps for a message from this tab", () => {
    openChat();
    watch("own");
    studio.browser.click('[contenteditable="true"]');
    studio.browser.js(`document.execCommand("insertText", false, ${JSON.stringify(sample("own", 80))})`);
    studio.browser.press("Enter");
    waitForEnd();
    expect(reply().text).toBe(`Echo: ${sample("own", 80)}`);
    expect(reply().steps).toBeGreaterThan(5);
  });

  it("continues without duplicates after a reload", async () => {
    openChat();
    watch("reload");
    await studio.send(BOT, sample("reload", 260));
    studio.browser.waitFor("window.__reply.steps > 1");
    expect(reply().text.endsWith(END)).toBe(false);
    openChat();
    watch("reload");
    waitForEnd();
    expect(reply().text).toBe(`Echo: ${sample("reload", 260)}`);
    expect(reply().steps).toBeGreaterThan(5);
  });
});
