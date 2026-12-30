import { readFileSync } from "node:fs";
import type { ApiClient } from "@duckbot/data";
import { expect } from "vite-plus/test";
import type { Browser } from "./f1-browser";

/** The states of a direct chat (#53), the same on web and Desktop. The Bots answer with the Echo Model. */
export interface ChatStates {
  browser: Browser;
  api: ApiClient;
  /** Slug of the Bot in the test, and of another Bot whose chat has only a few lines. */
  bot: string;
  other: string;
  /** Opens a chat inside the app, without a new load of the page. */
  go: (bot: string) => void;
}

const SENTENCE = "The team compared three project tools and wrote a short note about each one.";
const END = "End of the sample reply.";
const EDITOR = `document.querySelector('[contenteditable="true"]')`;
const LIST = `document.querySelector('main [data-slot="message-scroller-viewport"]')`;
const LAST_REPLY = `[...document.querySelectorAll('main [data-slot="bot-markdown"]')].at(-1)`;
const button = (name: string) =>
  `[...document.querySelectorAll("button")].some((b) => __visible(b) && __name(b) === ${JSON.stringify(name)})`;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function until(done: () => Promise<boolean>, timeoutMs = 60_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await done()) return;
    await pause(300);
  }
  throw new Error("Timed out");
}

const hasDraft = (text: string) => `${EDITOR}?.innerText.trim() === ${JSON.stringify(text)}`;
function clearDraft(b: Browser) {
  b.js(
    `(() => { ${EDITOR}.focus(); document.execCommand("selectAll"); document.execCommand("delete"); return true; })()`,
  );
  b.waitFor(hasDraft(""));
}

/** A second session of the User sends a message, so the Composer in the browser keeps its draft. */
async function sendFromElsewhere(api: ApiClient, bot: string, text: string) {
  const { ticket } = await api.wsTicket(bot);
  const socket = new WebSocket(api.chatSocketUrl(bot, ticket));
  await new Promise((done, failed) => {
    socket.addEventListener("open", done);
    socket.addEventListener("error", failed);
  });
  const runId = `run_${crypto.randomUUID()}`;
  socket.send(
    JSON.stringify({
      threadId: "main",
      runId,
      messages: [{ id: `msg_${runId}`, role: "user", content: text }],
      tools: [],
      context: [],
      state: {},
      forwardedProps: {},
    }),
  );
  await until(async () => (await api.listMessages(bot)).some((m) => m.runId === runId));
  socket.close();
}

export function startsAboveTheComposer({ browser, other, go }: ChatStates) {
  go(other);
  browser.waitFor(
    `(() => {
      const items = [...${LIST}.querySelectorAll('[data-slot="message-scroller-item"]')];
      if (!items.length) return false;
      const list = ${LIST}.getBoundingClientRect();
      const top = items[0].getBoundingClientRect().top - list.top;
      const bottom = list.bottom - items.at(-1).getBoundingClientRect().bottom;
      return top > 100 && bottom < 40;
    })()`,
  );
}

export async function keepsDraftAfterRefusal({ browser, api, bot, go }: ChatStates) {
  await api.updatePolicy(bot, { preset: "ask-for-changes" });
  go(bot);
  await sendFromElsewhere(api, bot, "/send sam@example.com hello sam");
  browser.waitFor(button("Deny"));
  browser.typeInComposer("Ask me tomorrow");
  browser.clickButton("Deny");
  browser.waitText("You denied");
  browser.waitFor(`!${button("Deny")}`);
  expect(browser.js<boolean>(hasDraft("Ask me tomorrow"))).toBe(true);
  clearDraft(browser);
}

/** Stop while the reply streams, and while the User reads older text. */
export async function keepsPlaceAfterStop({ browser, api, bot, go }: ChatStates) {
  go(bot);
  const text = `Sample stop. ${Array.from({ length: 400 }, () => SENTENCE).join(" ")} ${END}`;
  await sendFromElsewhere(api, bot, text);
  browser.waitFor(
    `${LAST_REPLY}?.textContent.startsWith("Echo: Sample stop.") && ${LAST_REPLY}.textContent.length > 400`,
  );
  browser.js(`(() => {
    ${LIST}.dispatchEvent(new WheelEvent("wheel", { deltaY: -300, bubbles: true }));
    ${LIST}.scrollTop = 40;
    return true;
  })()`);
  browser.waitFor(button("New reply"));
  const top = browser.js<number>(`${LIST}.scrollTop`);
  browser.typeInComposer("My next question");
  browser.clickButton("Stop");
  browser.waitFor(`!document.querySelector('button[aria-label="Stop"]')`);
  await until(async () => (await api.listTurns(bot)).every((t) => t.status !== "working"));
  // The saved reply replaces the live one.
  await pause(1500);
  expect(Math.abs(browser.js<number>(`${LIST}.scrollTop`) - top)).toBeLessThan(3);
  expect(browser.js<boolean>(hasDraft("My next question"))).toBe(true);
  const reply = browser.js<string>(`${LAST_REPLY}.textContent.trim()`);
  expect(`Echo: ${text}`.startsWith(reply)).toBe(true);
  expect(reply.length).toBeGreaterThan(400);
  expect(reply.endsWith(END)).toBe(false);

  browser.clickButton("New reply");
  browser.waitFor(`${LIST}.scrollHeight - ${LIST}.scrollTop - ${LIST}.clientHeight < 40 && !${button("New reply")}`);
  clearDraft(browser);
}

/** The User sends while the connection is down, and leaves the chat before it returns. */
export async function sendsOnceAfterReconnect({ browser, api, bot, other, go }: ChatStates) {
  go(other);
  // A socket that opens after this line is in the list, and `__offline` stops new ones.
  browser.js(`(() => {
    const Real = window.WebSocket;
    window.__sockets = [];
    window.__offline = false;
    window.WebSocket = class extends Real {
      constructor(url, protocols) {
        super(window.__offline ? "ws://127.0.0.1:59999/" : url, protocols);
        window.__sockets.push(this);
      }
    };
    return true;
  })()`);
  go(bot);
  browser.waitFor(`window.__sockets.some((s) => s.readyState === 1)`);
  browser.js(`((window.__offline = true), window.__sockets.forEach((s) => s.close()), true)`);
  browser.waitText("Connection lost. Reconnecting…");
  const text = `Sent offline ${Date.now()}`;
  browser.typeInComposer(text);
  browser.press("Enter");
  const shown = `[...document.querySelectorAll('main [data-sender="user"]')].filter((m) => m.innerText.includes(${JSON.stringify(text)})).length === 1`;
  browser.waitFor(shown);
  browser.typeInComposer("Still my draft");
  // The draft goes to the storage after a short delay.
  browser.waitFor(hasDraft("Still my draft"));
  const saved = async () =>
    (await api.listMessages(bot)).filter((m) => m.role === "user" && JSON.stringify(m.parts).includes(text)).length;
  expect(await saved()).toBe(0);
  go(other);
  browser.js(`((window.__offline = false), true)`);
  await until(async () => (await saved()) > 0);
  await pause(2000);
  expect(await saved()).toBe(1);
  go(bot);
  browser.waitFor(shown);
  browser.waitFor(hasDraft("Still my draft"));
  clearDraft(browser);
}

/** `bot`: a chat that this page did not open yet. */
export function showsErrorWithoutHistory({ browser, go }: ChatStates, bot: string) {
  browser.js(`(() => {
    const load = (window.__load = window.fetch);
    window.fetch = (...args) =>
      String(args[0]?.url ?? args[0]).includes("/api/bots/${bot}/messages")
        ? Promise.resolve(new Response("{}", { status: 500 }))
        : load(...args);
    return true;
  })()`);
  go(bot);
  browser.waitText("Couldn't load this chat");
  browser.js(`((window.fetch = window.__load), true)`);
  browser.clickButton("Try again");
  browser.waitFor(`!!${LIST} && !document.body.innerText.includes("Couldn't load this chat")`);
}

/** Restore the baseline theme while the User edits a draft. Run on both router types. */
export async function keepsDraftOnStyleRollback({ browser, api, bot, go }: ChatStates) {
  const css = readFileSync(new URL("./m19-theme.css", import.meta.url), "utf8");
  go(bot);
  const theme = (await api.me()).user.theme;
  const accent = 'getComputedStyle(document.documentElement).getPropertyValue("--accent").trim()';
  const initial = browser.js<string>(accent);
  browser.typeInComposer("Keep this draft during rollback");
  const editor = `document.activeElement === ${EDITOR}`;
  browser.waitFor(editor);
  browser.js(`(() => {
    const sheet = document.createElement("style");
    sheet.id = "m19-theme";
    sheet.textContent = ${JSON.stringify(css)};
    document.head.append(sheet);
    return true;
  })()`);
  try {
    browser.waitFor(`${accent} === (document.documentElement.classList.contains("dark") ? "#262626" : "#ebebeb")`);
    expect(browser.js<boolean>(editor)).toBe(true);
    expect(browser.js<boolean>(hasDraft("Keep this draft during rollback"))).toBe(true);
    expect((await api.me()).user.theme).toBe(theme);
  } finally {
    browser.js('((document.getElementById("m19-theme")?.remove()), true)');
  }
  browser.waitFor(`${accent} === ${JSON.stringify(initial)}`);
  expect(browser.js<boolean>(editor)).toBe(true);
  expect(browser.js<boolean>(hasDraft("Keep this draft during rollback"))).toBe(true);
  clearDraft(browser);
}
