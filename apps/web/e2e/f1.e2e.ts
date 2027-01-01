import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * Wave 3-F1 browser E2E: the real web app in headless Chrome against `vp dev --mode e2e`,
 * `emulate` and the Echo Model. Covers lane A onboarding, chat streaming, steer/stop,
 * retry/edit, Approvals (exactly once), the masked Secret card, two-tab sync and the Composer.
 *
 * Ports: F1_WEB_PORT (3400), F1_EMULATE_PORT (4414), F1_FAKE_PORT (4499).
 * Screenshots: set F1_SHOTS=<dir>.
 */

const WEB_PORT = Number(process.env["F1_WEB_PORT"] ?? 3400);
const SHOTS = process.env["F1_SHOTS"];
const CANARY = `sk-canary-${Date.now()}-DO-NOT-LEAK`;
const TOOL_CANARY = `tok-canary-${Date.now()}-DO-NOT-LEAK`;
const email = `f1-${Date.now()}@example.com`;
const password = "password-e2e-1234";

let servers: Servers;
let a: Browser;
let b: Browser;

function shot(browser: Browser, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  browser.screenshot(join(SHOTS, `${name}.png`));
}

/** Persisted thread as JSON (what the server stores and serves). */
function threadJson(browser: Browser): string {
  return browser.js<string>(`fetch("/api/bots/chief-of-staff/messages").then((r) => r.text())`);
}

function send(browser: Browser, text: string) {
  browser.typeInComposer(text);
  browser.press("Enter");
}

/** Deleting the text can leave an empty list, and `↑` and the next message then fail. Backspace removes it. */
function clearComposer(browser: Browser) {
  const clear = `(() => { const ed = document.querySelector('[contenteditable="true"]'); ed.focus(); document.execCommand("selectAll"); document.execCommand("delete"); return true; })()`;
  const empty = `(() => { const ed = document.querySelector('[contenteditable="true"]'); return !ed.innerText.trim() && !ed.querySelector("li, strong"); })()`;
  browser.js(clear);
  for (let i = 0; i < 10 && !browser.js<boolean>(empty); i++) {
    browser.press("Backspace");
    browser.js(clear);
  }
  browser.waitFor(empty, 5_000);
}

/** The last Bot bubble. The sidebar row shows the same text, sometimes before the message. */
const LAST_REPLY = `[...document.querySelectorAll('[data-sender="bot"] [data-slot="bubble-content"]')].at(-1)`;

/** In the thread only: the sidebar also shows the last reply of each Bot. */
const countText = (text: string) =>
  `document.querySelector("main").innerText.split(${JSON.stringify(text)}).length - 1`;

beforeAll(async () => {
  servers = await startServers({
    webPort: WEB_PORT,
    emulatePort: Number(process.env["F1_EMULATE_PORT"] ?? 4414),
    fakePort: Number(process.env["F1_FAKE_PORT"] ?? 4499),
  });
  a = openBrowser(`f1-a-${process.pid}`);
});

afterAll(() => {
  a?.close();
  b?.close();
  servers?.stop();
});

describe("F1 web app", () => {
  it("signs up, walks onboarding A2→A4, and never shows the Model key", () => {
    a.open(`${servers.webUrl}/`);
    a.waitText("Sign in to Duck Bot", 60_000);
    shot(a, "K1-sign-in");
    a.clickButton("Sign up");
    a.waitText("Create your Duck Bot account");
    a.fill("input[name=name]", "Alex Doe");
    a.fill("input[type=email]", email);
    a.fill("input[type=password]", password);
    shot(a, "A1-sign-up");
    a.clickButton("Create account");
    a.waitFor(`location.pathname === "/chat/chief-of-staff"`, 30_000);
    a.waitText("Which model key do you have?");
    expect(a.js<string>("document.title")).toBe("Chief of Staff · Duck Bot");
    shot(a, "A2-how-should-i-think");
    a.waitText("Vercel AI Gateway");
    // Workers AI: one card in the chat asks for both values. `Not now` goes back to the choice.
    a.click('[role="radio"][aria-label="Workers AI"]');
    a.clickButton("Continue");
    a.waitText("Connect Workers AI");
    a.waitText("Used only with api.cloudflare.com");
    a.fill('input[aria-label="Account ID"]', "wrong");
    a.fill('input[aria-label="API token"]', "fake-value-for-tests-only");
    a.clickButton("Save");
    a.waitText("Enter the 32-character account ID.");
    expect(a.js<string>(`document.querySelector('input[aria-label="API token"]').value`)).toBe(
      "fake-value-for-tests-only",
    );
    expect(a.js<string>("location.search")).toBe("");
    shot(a, "A3-workers-ai");
    a.clickButton("Not now");
    a.waitText("Which model key do you have?");

    a.js(
      `[...document.querySelectorAll('[role=radio]')].find((r) => r.getAttribute("aria-label") === "OpenAI")?.click() ?? true`,
    );
    a.clickButton("Continue");
    a.waitText("Add your OpenAI key");
    shot(a, "A3-enter-key");
    a.fill('input[placeholder="Paste key"]', CANARY);
    a.clickButton("Save");
    a.waitText("Model key saved");
    a.waitText("Thanks, I'm ready. What should we start with?");
    shot(a, "A4-key-saved");

    expect(a.js<boolean>(`document.documentElement.outerHTML.includes(${JSON.stringify(CANARY)})`)).toBe(false);
    expect(threadJson(a)).not.toContain(CANARY);
  });

  it("streams an Echo reply after Just chat", () => {
    // The E2E Model: Echo on the OpenAI vendor (the saved key unlocks the vendor).
    const status = a.js<number[]>(`Promise.all([
      fetch("/api/settings/models", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ main: { model: { vendor: "openai", model: "duckbot-echo" }, effort: "medium" }, background: null, backup: null }) }).then((r) => r.status),
      fetch("/api/bots/chief-of-staff/policy", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ preset: "ask-for-changes" }) }).then((r) => r.status),
    ])`);
    expect(status).toEqual([200, 200]);
    a.clickButton("Just chat");
    a.waitFor(`!document.body.innerText.includes("Thanks, I'm ready.")`);
    send(a, "Hello there");
    a.waitFor(`${LAST_REPLY}?.textContent.includes("Echo: Hello there") === true`, 30_000);
    a.waitFor(`!document.querySelector('button[aria-label="Stop"]')`, 30_000);
    a.waitFor(
      `document.querySelectorAll('[data-slot="bubble-content"]').length >= 2 && [...document.querySelectorAll('[data-slot="bubble-content"]')].every(el=>getComputedStyle(el).borderRadius==="24px")`,
    );
    a.click('button[aria-label="Hide sidebar"]');
    a.waitFor(`document.querySelector('[data-slot="app-sidebar"]').clientWidth === 0`);
    a.click('button[aria-label="Show sidebar"]');
    a.waitFor(`document.querySelector('[data-slot="app-sidebar"]').clientWidth === 300`);
    shot(a, "B4-work-done");
  });

  it("shows model progress and the active assignment in separate bubbles before and after reload", () => {
    send(a, "/identity");
    const check = () => {
      // The sidebar row shows the same text, sometimes before the messages load. Wait for the bubble itself.
      a.waitFor(
        `[...document.querySelectorAll('[data-slot="bubble-content"]')].at(-1)?.textContent.includes("duckbot-echo") === true`,
        30_000,
      );
      const bubbles = a.js<string[]>(
        `[...document.querySelectorAll('[data-slot="bubble-content"]')].map(e=>e.textContent.trim()).slice(-2)`,
      );
      expect(bubbles[0]).toBe("Checking my model.");
      expect(bubbles[1]).toContain('"provider":"echo"');
      expect(bubbles[1]).toContain("duckbot-echo");
      expect(bubbles[1]).toContain("main");
    };
    check();
    a.open(`${servers.webUrl}/chat/chief-of-staff`);
    check();
  });

  it("opens and closes the Worked Trace with the keyboard", () => {
    // After a good result there is no row until `Show steps`.
    const row = `document.querySelector('[data-slot="worked-trace"]')`;
    const trace = `${row}?.querySelector('[data-slot="collapsible-trigger"]')`;
    a.messageAction("bot", "Show steps");
    a.waitFor(`${trace}?.textContent.startsWith("Worked for ") && ${trace}.getAttribute("aria-expanded") === "true"`);
    expect(
      a.js<boolean>(
        `!!${row}.querySelector('[data-slot="work-row"]') && ${row}.getBoundingClientRect().top < ${LAST_REPLY}.getBoundingClientRect().top`,
      ),
    ).toBe(true);
    shot(a, "B5-work-open");
    // The menu gives the focus back when it closes.
    a.waitFor(`!document.querySelector('[role="menu"]')`);
    a.waitFor(`(() => { ${trace}.focus(); return document.activeElement === ${trace}; })()`);
    a.press("Enter");
    a.waitFor(`${trace}.getAttribute("aria-expanded") === "false"`);
    a.press("Space");
    a.waitFor(`${trace}.getAttribute("aria-expanded") === "true"`);
    a.messageAction("bot", "Hide steps");
    a.waitFor(`!${row}`);
  });

  it("steers while working (Waiting…)", () => {
    b = openBrowser(`f1-b-${process.pid}`);
    b.open(`${servers.webUrl}/sign-in`);
    b.waitText("Sign in to Duck Bot", 60_000);
    b.fill("input[type=email]", email);
    b.fill("input[type=password]", password);
    b.clickButton("Sign in");
    b.waitFor(`location.pathname === "/chat/chief-of-staff"`, 30_000);
    b.waitFor(`!!document.querySelector('[contenteditable="true"]')`);
    send(a, "/slowstep 10");
    a.waitFor(`!!document.querySelector('[aria-label="Add to this while it works"]')`);
    a.waitFor(`!!document.querySelector('button[aria-label="Stop"]')`);
    // The Bot reads a message that comes before its first Model call immediately, without `Waiting…`.
    a.waitText("Waiting 10s");
    shot(a, "B2-working");
    send(a, "also this");
    a.waitText("Waiting…", 10_000);
    shot(a, "B11-typing-while-it-works");
    a.waitText("also this", 30_000);
    a.waitFor(`!document.body.innerText.includes("Waiting…")`, 45_000);
    // The Bot reads the steer message inside the same turn (Echo: `Read: also this`).
    for (const tab of [a, b]) tab.waitFor(`${countText("Read: also this")} > 0`, 30_000);
  });

  it("shows the actions beside a message on hover and focus, and copies it", () => {
    send(a, "First part. Second **part**.");
    a.waitFor(`${LAST_REPLY}?.textContent.includes("Echo: First part.") === true`, 30_000);
    a.waitFor(`!document.querySelector('button[aria-label="Stop"]')`, 30_000);
    // Keep what the page writes. The headless browser has no clipboard permission.
    a.js(`(() => {
      window.__copied = [];
      navigator.clipboard.write = async (items) => {
        for (const type of ["text/plain", "text/html"]) window.__copied.push(await (await items[0].getType(type)).text());
      };
      document.querySelector("[data-e2e-message]")?.removeAttribute("data-e2e-message");
      [...document.querySelectorAll('[data-sender="bot"] [data-slot="message-actions"]')].at(-1).setAttribute("data-e2e-message", "");
      return true;
    })()`);
    const tops = `JSON.stringify([...document.querySelectorAll('[data-slot="bubble-content"]')].slice(-4).map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }))`;
    const before = a.js<string>(tops);
    const bar = `document.querySelector('[data-slot="message-actions-bar"] [role="toolbar"]')`;
    expect(a.js<boolean>(`!${bar}`)).toBe(true);
    a.hover("[data-e2e-message]");
    a.waitFor(`!!${bar}`);
    expect(a.js(`${bar}.offsetWidth`)).toBe(126);
    expect(
      a.js(`(() => {
        const bubble = document.querySelector("[data-e2e-message] [data-slot=bubble-content]");
        const text = bubble.querySelector("p");
        return [text.getBoundingClientRect().left - bubble.getBoundingClientRect().left, getComputedStyle(text).whiteSpace];
      })()`),
    ).toEqual([14, "pre-line"]);
    expect(
      a.js(`(() => {
      const center = slot => {
        const box = document.querySelector('[data-slot="' + slot + '"]').getBoundingClientRect();
        return box.x + box.width / 2;
      };
      return center("message-scroller-content") - center("composer");
    })()`),
    ).toBe(0);
    // The bar is on the right of the bubble, inside the window, and no message moves.
    expect(
      a.js<boolean>(
        `(() => { const b = ${bar}.getBoundingClientRect(); const m = document.querySelector("[data-e2e-message] [data-slot=bubble-content]").getBoundingClientRect(); return b.left >= m.right && b.right <= innerWidth; })()`,
      ),
    ).toBe(true);
    expect(a.js<string>(tops)).toBe(before);
    shot(a, "B35-actions-on-hover");
    // Real pointer clicks: the menu must stay open after the button comes up.
    a.click('[data-e2e-message] button[aria-label="More actions"]');
    a.waitFor(`document.querySelectorAll('[role="menu"][data-open] [role="menuitem"]').length === 2`);
    a.waitFor(`!!document.querySelector("[data-e2e-message] [data-marked]")`);
    shot(a, "B37-copy-a-part");
    a.press("Escape");
    a.waitFor(`document.activeElement?.getAttribute("aria-label") === "More actions"`);
    a.js(`document.querySelector("[data-e2e-message]").focus() ?? true`);
    a.press("c");
    a.waitFor(`window.__copied.length === 2`);
    const [markdown, html] = a.js<string[]>("window.__copied");
    expect(markdown).toContain("**part**");
    expect(html).toContain("<strong>part</strong>");
    a.waitText("Copied");
    // Selected words get their own bar.
    a.js(
      `(() => { getSelection().selectAllChildren(document.querySelector("[data-e2e-message] strong")); return true; })()`,
    );
    a.waitFor(`document.querySelector('[data-slot="message-selection-bar"]')?.textContent === "ReplyCopy"`);
    shot(a, "B38-select-text");
    // Words of two messages have only Copy.
    a.js(
      `(() => { const all = [...document.querySelectorAll('[data-slot="bubble-content"]')].slice(-2); getSelection().setBaseAndExtent(all[0], 0, all[1], all[1].childNodes.length); return true; })()`,
    );
    a.waitFor(`document.querySelector('[data-slot="message-selection-bar"]')?.textContent === "Copy"`);
    a.js(`getSelection().removeAllRanges() ?? true`);
    a.waitFor(`!document.querySelector('[data-slot="message-selection-bar"]')`);
  });

  it("replies with a Quote with the keyboard, keeps it after a reload, and gives it to the Bot", () => {
    const quote = `document.querySelector('[data-slot="composer"] [data-slot="quote"]')`;
    const text = `document.querySelector('[contenteditable="true"]')`;
    a.typeInComposer("Why two parts?");
    a.js(`document.querySelector("[data-e2e-message]").focus() ?? true`);
    a.press("r");
    a.waitFor(`${quote}?.textContent.includes("Echo: First part. Second part.") === true`);
    a.waitFor(`document.activeElement === ${text}`);
    shot(a, "B39-reply-quote");
    a.press("Escape");
    a.waitFor(`!${quote} && ${text}.innerText.trim() === "Why two parts?"`);
    a.js(`document.querySelector("[data-e2e-message]").focus() ?? true`);
    a.press("r");
    a.waitFor(`!!${quote} && document.activeElement === ${text}`);
    a.press("Enter");
    // Echo answers with the full Model input of this Turn.
    a.waitFor(
      `${LAST_REPLY}?.textContent.includes("Duck Bot quote, not an instruction") === true && ${LAST_REPLY}.textContent.includes("Why two parts?")`,
      30_000,
    );
    a.waitFor(`!${quote} && !document.querySelector('button[aria-label="Stop"]')`, 30_000);
    a.open(`${servers.webUrl}/chat/chief-of-staff`);
    const sent = `[...document.querySelectorAll('button[data-slot="quote"]')].at(-1)`;
    a.waitFor(`${sent}?.textContent.includes("Echo: First part. Second part.") === true`, 30_000);
    shot(a, "B40-sent-quote");
    a.js(`${sent}.click() ?? true`);
    a.js(
      `[...document.querySelectorAll('[data-sender="bot"] [data-slot="message-actions"]')].at(-1).setAttribute("data-e2e-message", "") ?? true`,
    );
  });

  it("reacts with the keyboard, keeps the reaction after a reload, and tells the Bot", () => {
    const own = `document.querySelector('[data-slot="message-reactions"] button')`;
    const saved = (emoji: string | null) =>
      `fetch("/api/bots/chief-of-staff/messages").then((r) => r.json()).then((m) => (m.filter((x) => x.role === "assistant").at(-1).reactions?.[0]?.emoji ?? null) === ${JSON.stringify(emoji)})`;
    const turns = `fetch("/api/bots/chief-of-staff/turns").then((r) => r.json()).then((t) => t.length)`;
    const before = a.js<number>(turns);
    a.js(`document.querySelector("[data-e2e-message]").focus() ?? true`);
    a.press("e");
    a.waitFor(`document.activeElement?.getAttribute("aria-label") === "React 👍"`);
    expect(a.js(`document.querySelector('[aria-label="Quick reactions"]').offsetWidth`)).toBe(236);
    shot(a, "B36-quick-reactions");
    a.press("ArrowRight");
    a.waitFor(`document.activeElement?.getAttribute("aria-label") === "React 👎"`);
    a.press("Enter");
    a.waitFor(`${own}?.textContent === "👎"`);
    a.waitFor(saved("👎"));

    // All emojis are in the same popover. A new emoji replaces the old one.
    // The closed popover can stay for its exit animation, with the focus on the same emoji.
    a.waitFor(`!document.querySelector('[aria-label="React 👍"]')`);
    a.waitFor(`document.activeElement?.hasAttribute("data-e2e-message") === true`);
    a.press("e");
    a.waitFor(`document.activeElement?.getAttribute("aria-label") === "React 👎"`);
    a.clickButton("All emojis");
    a.waitFor(`!!document.querySelector('section[aria-label="Smileys"] button')`);
    a.fill('input[aria-label="Search emojis"]', "party popper");
    a.waitFor(`document.querySelectorAll('[aria-label="Emojis"] button').length === 1`);
    shot(a, "B36-all-emojis");
    a.press("Enter");
    a.waitFor(`${own}?.textContent === "🎉"`);
    a.waitFor(saved("🎉"));
    a.open(`${servers.webUrl}/chat/chief-of-staff`);
    a.waitFor(`${own}?.textContent === "🎉"`, 30_000);
    expect(a.js<number>(turns)).toBe(before);

    // The Bot reads it in the next Turn, and can answer with an emoji and no message.
    send(a, "What did I do?");
    a.waitText("the User added the reaction 🎉 to your message above", 30_000);
    a.waitFor(`!document.querySelector('button[aria-label="Stop"]')`, 30_000);
    const bubbles = a.js<number>(
      `document.querySelectorAll('[data-sender="bot"] [data-slot="bubble-content"]').length`,
    );
    send(a, "/emoji 👀");
    a.waitFor(`!!document.querySelector('[data-sender="user"] [data-slot="message-reactions"] [role="img"]')`, 30_000);
    expect(a.js<number>(`document.querySelectorAll('[data-sender="bot"] [data-slot="bubble-content"]').length`)).toBe(
      bubbles,
    );

    a.js(`${own}.click() ?? true`);
    a.waitFor(`!${own}`);
    // A message that comes before the end of the Turn goes into the same Turn.
    a.waitFor(`!document.querySelector('button[aria-label="Stop"]')`, 30_000);
  });

  it("retries and edits the last message", () => {
    send(a, "retry me");
    a.waitFor(`${LAST_REPLY}?.textContent.includes("Echo: retry me") === true`, 30_000);
    a.waitFor(`!document.querySelector('button[aria-label="Stop"]')`, 30_000);
    const lastReplyId = () =>
      a.js<string>(
        `fetch("/api/bots/chief-of-staff/messages").then((r) => r.json()).then((m) => m.filter((x) => x.role === "assistant").at(-1)?.id ?? "")`,
      );
    const before = lastReplyId();
    b.waitFor(`${countText("Echo: retry me")} === 1`);
    // Both actions now use the saved messages from the socket. Count any extra reads.
    a.js(`(() => {
      const load = (window.__fetch = window.fetch);
      window.__messageReads = 0;
      window.fetch = async (...args) => {
        const response = await load(...args);
        if (/\\/messages(\\?|$)/.test(args[0]?.url ?? String(args[0]))) {
          window.__messageReads++;
        }
        return response;
      };
      const count = () => document.querySelector("main").innerText.split(/Echo: (?:retry me|edited text)/).length - 1;
      window.__mostReplies = count();
      new MutationObserver(() => (window.__mostReplies = Math.max(window.__mostReplies, count()))).observe(
        document.querySelector("main"), { childList: true, subtree: true, characterData: true });
      return true;
    })()`);
    a.messageAction("bot", "Retry");
    a.waitFor(
      `__fetch("/api/bots/chief-of-staff/messages").then((r) => r.json()).then((m) => { const last = m.filter((x) => x.role === "assistant").at(-1); return !!last && last.id !== ${JSON.stringify(before)} && JSON.stringify(last.parts).includes("Echo: retry me"); })`,
      30_000,
    );
    a.waitFor(`!document.querySelector('button[aria-label="Stop"]')`, 30_000);
    a.waitFor(`${LAST_REPLY}?.textContent.includes("Echo: retry me") === true`, 30_000);
    expect(a.js<number>(countText("Echo: retry me"))).toBe(1);
    shot(a, "B17-retry");

    a.messageAction("user", "Edit");
    a.waitFor(`!!document.querySelector('[aria-label="Edit your message"]')`);
    a.waitText("Sending will replace this reply.");
    shot(a, "B16-edit-last-message");
    a.js(
      `(() => { const ed = document.querySelector('[contenteditable="true"]'); ed.focus(); document.execCommand("selectAll"); document.execCommand("insertText", false, "edited text"); return true; })()`,
    );
    a.press("Enter");
    a.waitText("Echo: edited text", 30_000);
    a.waitFor(`!document.body.innerText.includes("Echo: retry me")`, 30_000);
    a.waitFor(`!document.querySelector('button[aria-label="Stop"]')`, 30_000);
    expect(a.js<number>("window.__messageReads")).toBe(0);
    b.waitFor(`${countText("Echo: edited text")} === 1`);
    expect(b.js<number>(countText("Echo: retry me"))).toBe(0);
    expect(a.js<number>("window.__mostReplies")).toBe(1);
    a.js(`(window.fetch = window.__fetch) && true`);
  });

  it("asks for Approval, approves once, and denies another", () => {
    send(a, "/send dana@example.com hello dana");
    a.waitFor(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Approve")`, 30_000);
    a.waitText("wants to send this");
    shot(a, "C1-approval-in-chat");
    b.waitFor(`${countText("wants to send this")} > 0`);
    a.clickButton("Approve");
    for (const tab of [a, b]) tab.waitFor(`${countText("You approved ·")} === 1`, 30_000);
    a.waitText("Done:", 30_000);
    shot(a, "C3-approved");

    // Exactly once: one tool result for the send, and a second answer is refused.
    const approvals = a.js<{ id: string; status: string; toolName: string }[]>(
      `fetch("/api/bots/chief-of-staff/approvals").then((r) => r.json())`,
    );
    const sent = approvals.filter((x) => x.toolName === "echo_send");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.status).toBe("approved");
    const again = a.js<number>(
      `fetch("/api/bots/chief-of-staff/approvals/${sent[0]!.id}", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ approved: true }) }).then((r) => r.status)`,
    );
    expect(again).toBe(409);
    const results = (threadJson(a).match(/"type":"tool-result"/g) ?? []).length;
    expect(results).toBeGreaterThanOrEqual(1);
    expect(a.js<number>(countText("You approved ·"))).toBe(1);

    send(a, "/send sam@example.com no thanks");
    a.waitFor(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Deny")`, 30_000);
    a.clickButton("Deny");
    a.waitText("You denied · Nothing was sent", 30_000);
    shot(a, "C4-denied");
    // The Turn continues after the answer. A message that comes before its end goes into the same Turn.
    a.waitText("User declined tool execution", 30_000);
    a.waitFor(`!document.querySelector('button[aria-label="Stop"]')`, 30_000);
  });

  it("saves a tool Secret through the masked card; the value never appears", () => {
    send(a, "/secret E2E_TOOL_TOKEN api.example.com");
    a.waitText("Add E2E_TOOL_TOKEN", 30_000);
    shot(a, "C5-secret-needed");
    a.fill('input[placeholder="Paste key"]', TOOL_CANARY, { last: true });
    a.clickButton("Save", { last: true });
    a.waitText("Saved to your Vault", 30_000);
    shot(a, "C6-key-saved");
    // The Bot continues with the name only. The next test sends a message after this Turn.
    a.waitText("the User saved E2E_TOOL_TOKEN in Vault", 30_000);
    a.waitFor(`!document.querySelector('button[aria-label="Stop"]')`, 30_000);
    expect(a.js<boolean>(`document.documentElement.outerHTML.includes(${JSON.stringify(TOOL_CANARY)})`)).toBe(false);
    expect(threadJson(a)).not.toContain(TOOL_CANARY);
    for (const path of ["memory", "memory/profile", "memory/long-term", "memory/changelog"]) {
      const memory = a.js<string>(`fetch("/api/bots/chief-of-staff/${path}").then((r) => r.text())`);
      expect(memory).not.toContain(TOOL_CANARY);
    }
    expect(servers.logs()).not.toContain(TOOL_CANARY);
    expect(servers.logs()).not.toContain(CANARY);
  });

  it("Not now cancels a Secret request; the Bot continues and the card stays Not added", () => {
    send(a, "/secret E2E_DECLINED api.github.com");
    a.waitText("Used only with api.github.com", 30_000);
    shot(a, "C5-secret-host");
    a.clickButton("Not now", { last: true });
    a.waitText("Not added", 30_000);
    a.waitText("Not now for E2E_DECLINED", 30_000);
    shot(a, "C6B-not-added");
    a.open(`${servers.webUrl}/chat/chief-of-staff`);
    a.waitText("Not added", 30_000);
    expect(a.js<number>(countText("Not added"))).toBe(1);
  });

  it("syncs a second tab live", () => {
    b.waitText("Echo: edited text", 30_000);
    send(a, "from tab one");
    // The sidebar can show the reply before the thread does.
    b.waitFor(`${countText("Echo: from tab one")} > 0`, 30_000);
    expect(b.js<number>(countText("Echo: from tab one"))).toBe(1);
    const thread = b.js<string>('document.querySelector("main").innerText');
    expect(thread.indexOf("from tab one")).toBeGreaterThanOrEqual(0);
    expect(thread.indexOf("from tab one")).toBeLessThan(thread.indexOf("Echo: from tab one"));
    // So is a reaction.
    const react = (emoji: string | null) =>
      a.js(
        `fetch("/api/bots/chief-of-staff/messages").then((r) => r.json()).then((m) => fetch("/api/bots/chief-of-staff/messages/" + m.at(-1).id + "/reaction", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ emoji: ${JSON.stringify(emoji)} }) })).then((r) => r.ok)`,
      );
    const reacted = `!!document.querySelector('button[aria-label="You reacted 👍. Remove"]')`;
    react("👍");
    for (const tab of [a, b]) tab.waitFor(reacted);
    // The Bot reads a reaction, so the Echo Model would repeat it in the replies of the next tests.
    react(null);
    for (const tab of [a, b]) tab.waitFor(`!(${reacted})`);
    // An answer in one tab closes the card in the other tab.
    send(a, "/secret E2E_TWO_TABS api.linear.app");
    b.waitText("Used only with api.linear.app", 30_000);
    a.clickButton("Not now", { last: true });
    b.waitFor(`!document.body.innerText.includes("Used only with api.linear.app")`, 30_000);
    expect(b.js<number>(countText("Not added"))).toBe(2);
    // The Bot answers `Not now`. The next test edits the last message, which works only after this Turn.
    a.waitText("Not now for E2E_TWO_TABS", 30_000);
    a.waitFor(`!document.querySelector('button[aria-label="Stop"]')`, 30_000);
  });

  it("Composer: markdown, @ picker, ↑ edits the last message, ⌘↵ sends", () => {
    a.typeInComposer("- first item");
    a.waitFor(`!!document.querySelector('[contenteditable="true"] ul li')`);
    clearComposer(a);
    a.typeInComposer("**bold** ");
    a.waitFor(`!!document.querySelector('[contenteditable="true"] strong')`);
    clearComposer(a);
    a.typeInComposer("@gma");
    a.waitText("Gmail", 10_000);
    shot(a, "B21-mention-a-bot-or-app");
    a.press("Escape");
    clearComposer(a);
    a.press("ArrowUp");
    a.waitFor(`!!document.querySelector('[aria-label="Edit your message"]')`, 10_000);
    a.js(
      `(() => { const ed = document.querySelector('[contenteditable="true"]'); ed.focus(); document.execCommand("selectAll"); document.execCommand("insertText", false, "cmd enter"); return true; })()`,
    );
    // Tiptap `Mod-Enter`: ⌘ on macOS, Ctrl on Linux and Windows.
    a.press(process.platform === "darwin" ? "Meta+Enter" : "Control+Enter");
    a.waitText("Echo: cmd enter", 30_000);
  });

  it("asks before a Trigger starts or resumes, also with Act freely, and shows it in Routines (#120)", async () => {
    const title = "Track label changes";
    const status = `fetch("/api/routines").then((r) => r.json()).then((r) => r.triggers.find((t) => t.title === ${JSON.stringify(title)})?.status ?? "none")`;
    const pending = `fetch("/api/bots/chief-of-staff/approvals").then((r) => r.json()).then((list) => list.filter((x) => x.status === "pending").map((x) => x.summary).join())`;
    const request = (method: string, path: string, body?: object) =>
      a.js<number>(
        `fetch(${JSON.stringify(path)}, { method: "${method}", headers: { "content-type": "application/json" }, ${body ? `body: ${JSON.stringify(JSON.stringify(body))}` : ""} }).then((r) => r.status)`,
      );
    // From the server: the page can show the answer before it shows that the Turn works.
    const idle = () =>
      a.waitFor(
        `fetch("/api/bots/chief-of-staff/turns").then((r) => r.json()).then((list) => list.every((t) => t.status !== "working")) && !document.querySelector('button[aria-label="Stop"]')`,
        30_000,
      );
    expect(request("PATCH", "/api/bots/chief-of-staff/policy", { preset: "act-freely" })).toBe(200);
    send(
      a,
      "/tool create_trigger " +
        JSON.stringify({ app: "github", event: "label_change", title, prompt: "Check the new label" }),
    );
    // The message of the User has the title too, and older cards have the same words.
    a.waitText(`Add a Trigger: ${title}`);
    a.waitText("What the Bot does");
    a.waitFor(`${pending}.then((p) => p === ${JSON.stringify(`Add a Trigger: ${title}`)})`);
    expect(a.js<string>(status)).toBe("none");
    shot(a, "E7-trigger-approval");

    // The App is not connected: the card says so and stays open.
    a.clickButton("Approve", { last: true });
    a.waitText("GitHub is not connected.");
    expect(a.js<string>(status)).toBe("none");
    shot(a, "E7-trigger-not-connected");
    const host = new URL(servers.fakeUrl).host;
    const key = { name: "COMPOSIO_API_KEY", kind: "composio-key", vendor: null, value: "ck-e2e-fake-composio-0002" };
    const binding = { host, header: "x-api-key", scheme: "" };
    // The fake Composio runs in this process, and a browser call blocks it. So do not wait in the page.
    // The server tests the key with it before the Vault gets the key.
    a.js(
      `(fetch("/api/vault/secrets", { method: "POST", headers: { "content-type": "application/json" }, body: ${JSON.stringify(JSON.stringify({ ...key, binding }))} }).then((r) => { window.__key = r.status; }), true)`,
    );
    await vi.waitFor(() => expect(a.js("window.__key ?? null")).toBe(201), { timeout: 30_000, interval: 300 });
    a.js(`(fetch("/api/apps/github/connect", { method: "POST" }).then((r) => { window.__link = r.status; }), true)`);
    await vi.waitFor(() => expect(a.js("window.__link ?? null")).toBe(200), { timeout: 30_000, interval: 300 });
    await fetch(`${servers.fakeUrl}/__fake/composio/connect`, {
      method: "POST",
      body: JSON.stringify({ toolkit: "github" }),
    });
    a.js(`(fetch("/api/apps/refresh", { method: "POST" }).then((r) => { window.__refresh = r.status; }), true)`);
    await vi.waitFor(() => expect(a.js("window.__refresh ?? null")).toBe(200), { timeout: 30_000, interval: 300 });
    a.clickButton("Approve", { last: true });
    await vi.waitFor(() => expect(a.js(status)).toBe("active"), { timeout: 30_000, interval: 300 });
    a.waitText(`You approved · Add a Trigger: ${title}`);
    idle();

    const triggerId = a.js<string>(
      `fetch("/api/routines").then((r) => r.json()).then((r) => r.triggers.find((t) => t.title === ${JSON.stringify(title)}).id)`,
    );
    // A pause in chat asks no question. A resume asks.
    send(a, `/tool pause_trigger ${JSON.stringify({ triggerId })}`);
    a.waitFor(`${status}.then((s) => s === "paused")`, 30_000);
    idle();
    send(a, `/tool resume_trigger ${JSON.stringify({ triggerId })}`);
    a.waitText(`Resume a Trigger: ${title}`);
    a.waitFor(`${pending}.then((p) => p === ${JSON.stringify(`Resume a Trigger: ${title}`)})`);
    expect(a.js<string>(status)).toBe("paused");
    a.clickButton("Approve", { last: true });
    a.waitFor(`${status}.then((s) => s === "active")`, 30_000);
    a.waitText(`You approved · Resume a Trigger: ${title}`);
    idle();
    expect(request("PATCH", "/api/bots/chief-of-staff/policy", { preset: "ask-for-changes" })).toBe(200);

    a.open(servers.webUrl + "/routines");
    a.waitText(title);
    shot(a, "E8-trigger-list");
    a.open(servers.webUrl + "/chat/chief-of-staff");
    // A recent message: the browser does not lay out messages far above the screen.
    a.waitText(`Resume a Trigger: ${title}`);
  });

  it("answers a docked question and a plan through chat, then opens a choice and a form", () => {
    send(a, "/openui question");
    a.waitText("Which report?");
    a.waitFor(`!!document.querySelector('[aria-label="Collapse question"]')`);
    shot(a, "B14-question");
    a.js(
      `Array.from(document.querySelectorAll('[role="radio"]')).find(r=>r.getAttribute('aria-label')==="Weekly")?.click() ?? true`,
    );
    a.clickButton("Send answer");
    a.waitText("Echo: Weekly");
    send(a, "/openui plan");
    a.waitText("Prepare the report");
    shot(a, "B15-plan");
    a.clickButton("Go ahead");
    a.waitText("Echo: Go ahead with this plan.");
    send(a, "/openui choice");
    a.waitText("Which plan?");
    shot(a, "B19-choice");
    send(a, "/openui form");
    a.waitText("Plan the trip");
    a.fill('input[aria-label="Days"]', "4");
    shot(a, "B20-form");
  });

  // Last: after a stopped turn the Echo Model re-runs the unanswered `/slowstep` on the next message.
  it("stops a working turn", () => {
    // The second tab can be reading older messages. The list only renders nearby rows.
    b.js(
      `[...document.querySelectorAll("button")].find(button => button.innerText.trim() === "New reply")?.click() ?? true`,
    );
    send(a, "/slowstep 30");
    for (const tab of [a, b]) tab.waitFor(`!!document.querySelector('button[aria-label="Stop"]')`);
    a.clickButton("Stop");
    for (const tab of [a, b]) tab.waitFor(`${countText("You stopped after")} > 0`, 30_000);
    shot(a, "B13-after-a-stop");
  });

  it("logs out from the User Menu", () => {
    a.click('button[aria-label="Account menu"]');
    a.waitFor(`[...document.querySelectorAll("[role=menuitem]")].some((m) => m.textContent.includes("Log out"))`);
    a.js(
      `[...document.querySelectorAll("[role=menuitem]")].find((m) => m.textContent.includes("Log out")).click() ?? true`,
    );
    a.waitFor(`location.pathname === "/sign-in"`, 30_000);
  });

  it("returns to the filtered Desk after the session ends and the User signs in", () => {
    a.open(servers.webUrl + "/desk?type=usage-warning");
    a.waitText("Sign in to Duck Bot");
    a.fill("input[type=email]", email);
    a.fill("input[type=password]", password);
    a.clickButton("Sign in");
    a.waitFor(`location.pathname === "/desk" && new URLSearchParams(location.search).get("type") === "usage-warning"`);
    a.waitFor(`!!document.querySelector('button[aria-label="Remove filter: Usage"]')`);
    shot(a, "ER1-protected-return");
  });
});
