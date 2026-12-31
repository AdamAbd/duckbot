import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { withChatFiles, type ChatFile } from "@duckbot/domain";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * Phase 2 Wave A screens (lane I) in a real browser against real workerd: the sidebar rows,
 * the `?new=` dialog, Group (intros, Round Limit), Channel (Reply Summary, Thread Panel), the Desk
 * `channel-reply` card, and the Handoff dock. The Echo Model answers every Bot. Screenshots go to
 * `P2A_SHOTS` (default: a temp folder) at 1440×900.
 */

const SHOTS = process.env["P2A_SHOTS"] ?? join(process.env["TMPDIR"] ?? "/tmp", "duckbot-p2a-shots");
let servers: Servers;
let a: Browser;
const email = `p2a-ui-${crypto.randomUUID()}@example.test`;

function shot(name: string) {
  a.screenshot(join(SHOTS, `${name}.png`));
}

const post = (path: string, method: string, body: unknown) =>
  `fetch(${JSON.stringify(path)}, { method: ${JSON.stringify(method)}, headers: { "content-type": "application/json" }, body: ${JSON.stringify(JSON.stringify(body))} }).then((r) => r.status)`;

/** As `post`, but gives the JSON of the answer. */
const send = (path: string, body: unknown) =>
  `fetch(${JSON.stringify(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(${JSON.stringify(body)}) }).then((r) => r.json())`;

/** Send a chat message over the Bot socket from the page (cookie session), like the Composer. */
function sendOverSocket(bot: string, text: string) {
  a.js(`new Promise((resolve, reject) => {
    const url = new URL("/api/bots/${bot}/ws", location.origin);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(url);
    ws.onerror = () => reject(new Error("socket"));
    ws.onopen = () => {
      const t = ${JSON.stringify(text)};
      ws.send(JSON.stringify({ threadId: "main", runId: "run_" + crypto.randomUUID(), messages: [{ id: "msg_" + crypto.randomUUID(), role: "user", content: t, parts: [{ type: "text", content: t }] }], tools: [], context: [], state: {}, forwardedProps: {} }));
      setTimeout(() => { ws.close(); resolve(true); }, 500);
    };
  })`);
}

function sendComposer(text: string) {
  a.typeInComposer(text);
  a.press("Enter");
}

beforeAll(async () => {
  mkdirSync(SHOTS, { recursive: true });
  servers = await startServers({ webPort: 3106, emulatePort: 4120, fakePort: 4195 });
  a = openBrowser(`p2a-${process.pid}`);
}, 240_000);

afterAll(() => {
  a?.close();
  servers?.stop();
});

describe("P2A screens", () => {
  it("signs up and uses the Echo Model", () => {
    a.open(`${servers.webUrl}/sign-up`);
    a.waitText("Create your Duck Bot account", 60_000);
    a.fill("input[name=name]", "Alex Doe");
    a.fill("input[type=email]", email);
    a.fill("input[type=password]", "password-e2e-1");
    a.clickButton("Create account");
    a.waitFor(`location.pathname === "/chat/chief-of-staff"`, 30_000);
    const status = a.js<number[]>(`Promise.all([
      ${post("/api/settings/models", "PUT", {
        main: { model: { vendor: "openai", model: "duckbot-echo" }, effort: "medium" },
        background: { model: { vendor: "openai", model: "duckbot-echo" }, effort: "low" },
        backup: null,
      })},
      ${post("/api/onboarding", "POST", { action: "skip" })},
    ])`);
    expect(status[0]).toBe(200);
  });

  it("creates a Bot from the new dialog and lists it under Recent (I1)", () => {
    a.clickButton("New Bot, Group or Channel");
    a.waitFor(`document.querySelectorAll('[role="menu"][data-open] [role="menuitem"]').length === 3`);
    a.js(
      `[...document.querySelectorAll('[role="menuitem"]')].find((m) => m.textContent === "New Bot").click() ?? true`,
    );
    a.waitFor(`!!document.querySelector("#new-name")`);
    a.fill("#new-name", "Research Bot");
    a.fill("#new-description", "Finds sources and checks facts.");
    shot("I1-new-bot");
    a.clickButton("Create");
    a.waitFor(`location.pathname === "/chat/research-bot"`, 30_000);
    a.waitFor(`!!document.querySelector('section[aria-label="Recent"]')`);
    expect(a.js<string>(`document.querySelector('section[aria-label="Recent"]').innerText`)).toContain("Research Bot");
    expect(a.js<number>(post("/api/bots", "POST", { name: "Code Bot", character: "code-bot" }))).toBeLessThan(300);
  });

  it("changes the name and the instructions beside the chat, and keeps them after a reload (#81)", () => {
    const panel = `document.querySelector('[data-testid="bot-panel"]')`;
    const value = (id: string) => `document.querySelector("#${id}")?.value`;
    a.open(`${servers.webUrl}/chat/code-bot?panel=profile`);
    a.waitFor(`${value("bot-name")} === "Code Bot" && ${value("bot-instructions")} === ""`);
    // Beside the chat: 400 px, no layer on the page, and the Composer works.
    expect(a.js<number>(`${panel}.getBoundingClientRect().width`)).toBe(400);
    expect(
      a.js<boolean>(
        `document.querySelector("main").getBoundingClientRect().right <= ${panel}.getBoundingClientRect().left && !document.querySelector('[data-slot$="-overlay"]')`,
      ),
    ).toBe(true);
    // Clear the existing name first. A fill can append to the controlled input.
    a.click("#bot-name");
    a.press("Control+a");
    a.press("Backspace");
    a.waitFor(`${value("bot-name")} === ""`);
    a.fill("#bot-name", "Build Bot");
    a.fill("#bot-instructions", "Write short answers.");
    const edited = `${value("bot-name")} === "Build Bot" && ${value("bot-instructions")} === "Write short answers."`;
    expect(a.js<boolean>(edited)).toBe(true);
    shot("J1-profile-changed");
    a.clickButton("Save");
    a.waitFor(`![...${panel}.querySelectorAll("button")].some((b) => /^(Save|Saving…|Cancel)$/.test(b.textContent))`);
    a.waitFor(`document.querySelector('[data-slot="bot-identity"] [data-slot="bot-name"]')?.innerText === "Build Bot"`);
    a.open(`${servers.webUrl}/chat/code-bot?panel=profile`);
    a.waitFor(edited);

    // On a phone: a drawer without ×. An old link opens the page with its new name.
    a.viewport(390, 844);
    a.open(`${servers.webUrl}/chat/code-bot?panel=profile&view=computer`);
    a.waitFor(`${panel}?.closest('[data-slot="drawer-content"]')?.innerText.includes("Computers")`);
    expect(a.js<boolean>(`!!${panel}.querySelector('[aria-label="Close"]')`)).toBe(false);
    // The drawer still moves up, so a click at a position can miss the button.
    a.js(`${panel}.querySelector('[aria-label="Back"]').click() ?? true`);
    a.waitFor(`${value("bot-name")} === "Build Bot"`);
    shot("N1-profile");
    a.viewport(1440, 900);
    // The next tests use the first name.
    expect(a.js<number>(post("/api/bots/code-bot", "PATCH", { name: "Code Bot", instructions: "" }))).toBe(200);
  });

  it("shows a Handoff with Pause and Reassign while the delegated Bot waits (I2)", () => {
    a.open(`${servers.webUrl}/chat/chief-of-staff`);
    a.waitFor(`!!document.querySelector('[contenteditable="true"]')`, 30_000);
    // Send tools need a Policy that asks (a new Bot starts read-only).
    expect(a.js<number>(post("/api/bots/research-bot/policy", "PATCH", { preset: "ask-for-changes" }))).toBe(200);
    sendOverSocket(
      "chief-of-staff",
      `/tool delegate_task ${JSON.stringify({ bot: "research-bot", task: "/send dana@example.com Pricing table attached" })}`,
    );
    // The row of the Handoff, and no other text with this name, has the menu.
    const options = 'button[aria-label="Handoff options for Research Bot"]';
    a.waitFor(`!!document.querySelector(${JSON.stringify(options)})`, 30_000);
    a.click(options);
    a.waitFor(
      `[...document.querySelectorAll('[role="menu"][data-open] [role="menuitem"]')].map((m) => m.textContent).join() === "Pause,Reassign"`,
    );
    shot("I2-handoff");
    a.js(`[...document.querySelectorAll('[role="menuitem"]')].find((m) => m.textContent === "Pause").click() ?? true`);
    a.waitFor(`!document.querySelector(${JSON.stringify(options)})`, 30_000);
  });

  it("runs a Group: intros, chips, Echo replies, Round Limit (I3, I10)", () => {
    a.open(`${servers.webUrl}/chat/chief-of-staff?new=group`);
    a.waitText("New Group", 30_000);
    a.fill("#new-name", "Launch team");
    a.click("#member-chief-of-staff");
    a.click("#member-research-bot");
    a.clickButton("Create Group");
    a.waitFor(`location.pathname.startsWith("/groups/")`, 30_000);
    a.waitText("I lead this Group", 30_000);
    expect(a.js<string>(`document.querySelector('section[aria-label="Recent"]')?.innerText ?? ""`)).toContain(
      "Launch team",
    );
    shot("I3-group");
    const id = a.js<string>(`location.pathname.split("/")[2]`);
    expect(a.js<number>(post(`/api/groups/${id}`, "PATCH", { responderMode: "all", roundLimit: 1 }))).toBe(200);
    sendComposer("Plan the launch post");
    a.waitText("Round limit reached", 60_000);
    a.waitText("Echo:");
    shot("I10-round-limit");
    a.clickButton("Request summary");
    // The lead answers the summary request (with the Echo Model it repeats the request).
    a.waitText("Summarize the discussion so far", 30_000);
  });

  it("runs a Channel: welcome, labels, Reply Summary, Thread Panel (I4, I11, I5)", () => {
    a.open(`${servers.webUrl}/chat/chief-of-staff?new=channel`);
    a.waitText("New Channel", 30_000);
    a.fill("#new-name", "pricing-desk");
    a.fill("#new-description", "Price checks and plan changes.");
    a.click("#member-chief-of-staff");
    a.click("#member-research-bot");
    a.clickButton("Create Channel");
    a.waitFor(`location.pathname === "/channels/pricing-desk"`, 30_000);
    a.waitText("Price checks and plan changes.", 30_000);
    shot("I4-channel");
    sendComposer("status=open Check the price of the Pro plan");
    a.waitText("status=open", 30_000);
    // The welcome has a summary too, and it can come first: wait for both, then open the last one.
    a.waitFor(`document.querySelectorAll('[data-slot="reply-summary"]').length >= 2`, 60_000);
    shot("I11-reply-summary");
    a.js(`[...document.querySelectorAll('[data-slot="reply-summary"]')].at(-1).click()`);
    a.waitFor(`location.search.includes("thread=")`, 30_000);
    a.waitText("Echo:", 30_000);
    shot("I5-thread-panel");
  });

  it("shows a Secret request in a Channel and in a Group, with the same state as Desk (#128)", () => {
    const VALUE = "fake-value-for-tests-only";
    const openOnDesk = () =>
      a.js<number>(`fetch("/api/desk?type=secret-request").then((r) => r.json()).then((d) => d.needsYou.length)`);
    const thread = a.js<string>(
      `${send("/api/channels/pricing-desk/threads", { markdown: "/secret CHANNEL_TOKEN api.linear.app" })}.then((r) => r.threadId)`,
    );
    a.open(`${servers.webUrl}/channels/pricing-desk?thread=${thread}`);
    a.waitText("Used only with api.linear.app", 60_000);
    expect(openOnDesk()).toBe(1);
    shot("I5-secret-request");
    a.fill('input[placeholder="Paste key"]', VALUE, { last: true });
    a.clickButton("Save", { last: true });
    a.waitText("Saved to your Vault", 30_000);
    expect(openOnDesk()).toBe(0);

    const group = a.js<string>(
      `fetch("/api/groups").then((r) => r.json()).then((g) => g.find((x) => x.name === "Launch team").id)`,
    );
    a.open(`${servers.webUrl}/groups/${group}`);
    a.waitText("Launch team", 30_000);
    a.js(send(`/api/groups/${group}/messages`, { text: "/secret GROUP_TOKEN api.github.com" }));
    a.waitText("Used only with api.github.com", 60_000);
    expect(openOnDesk()).toBe(1);
    shot("I3-secret-request");
    a.clickButton("Not now", { last: true });
    a.waitText("Not added", 30_000);
    expect(openOnDesk()).toBe(0);
    a.open(`${servers.webUrl}/groups/${group}`);
    a.waitText("Not added", 30_000);

    const states = a.js<string>(
      `Promise.all(["/api/groups/${group}/state", "/api/channels/pricing-desk/threads/${thread}", "/api/bots/research-bot/memory"].map((p) => fetch(p).then((r) => r.text()))).then((t) => t.join())`,
    );
    expect(states).toContain('"type":"secret-request"');
    expect(states).not.toContain(VALUE);
    expect(servers.logs()).not.toContain(VALUE);
  });

  it("turns off the link of a Report from its card, also after a reload (#121)", async () => {
    const page = `${servers.webUrl}/chat/research-bot`;
    a.open(page);
    a.waitFor(`!!document.querySelector('[contenteditable="true"]')`, 30_000);
    sendOverSocket(
      "research-bot",
      `/tool publish_report ${JSON.stringify({ title: "Pricing", markdown: "# Plans for Acme" })}`,
    );
    a.waitText('Publish the report "Pricing" behind a link', 60_000);
    a.clickButton("Approve", { last: true });
    a.waitText("The link is on.", 60_000);
    const path = a.js<string>(
      `fetch("/api/bots/research-bot/messages").then((r) => r.text()).then((t) => t.match(/\\/api\\/r\\/[A-Za-z0-9_-]{43}/)[0])`,
    );
    const open = () => fetch(`${servers.webUrl}${path}`);
    expect(await (await open()).text()).toContain("Plans for Acme");

    a.clickButton("Turn off link");
    a.waitText("People with the link can no longer open this Report.");
    shot("report-turn-off-link");
    a.clickButton("Cancel");
    a.waitFor(`!document.querySelector('[role="alertdialog"]')`);
    expect((await open()).status).toBe(200);

    a.clickButton("Turn off link");
    a.waitText("People with the link can no longer open this Report.");
    a.clickButton("Turn off link", { last: true });
    a.waitText("The link is off.", 30_000);
    const gone = await open();
    expect(gone.status).toBe(404);
    expect(await gone.text()).not.toContain("Plans for Acme");
    a.open("about:blank");
    a.open(page);
    a.waitText("The link is off.", 30_000);
    expect(a.js<boolean>(`document.body.innerText.includes("Turn off link")`)).toBe(false);
    shot("report-link-off");
  });

  it("shows Channel replies on Desk and opens the Thread (I6)", () => {
    a.open(`${servers.webUrl}/desk`);
    a.waitText("New replies in #pricing-desk", 60_000);
    shot("I6-desk-channel-reply");
    // Other cards on Desk also have `Open chat`: use the one of this Channel.
    a.waitFor(
      `(() => { const card = [...document.querySelectorAll('[data-slot="thread-card"]')].find((c) => c.innerText.includes("New replies in #pricing-desk")); const b = [...(card?.querySelectorAll("button") ?? [])].find((x) => x.textContent.trim() === "Open chat"); b?.click(); return !!b; })()`,
      30_000,
    );
    a.waitFor(`location.pathname === "/channels/pricing-desk" && location.search.includes("thread=")`, 30_000);
  });

  it("answers when a file is missing and keeps the file states after a reload (M21)", () => {
    a.open(`${servers.webUrl}/chat/code-bot`);
    a.waitFor(`!!document.querySelector('[contenteditable="true"]')`, 30_000);
    const path = "/api/bots/code-bot/attachments";
    const upload = (name: string, body: string) =>
      a.js<ChatFile>(
        `fetch(${JSON.stringify(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: ${JSON.stringify(name)}, mime: "text/plain", size: ${body.length}, data: btoa(${JSON.stringify(body)}) }) }).then((r) => r.json())`,
      );
    const lost = upload("lost.txt", "gone");
    const short = upload("short.txt", "short body");
    const long = upload("long.txt", "x".repeat(32_001));
    expect(a.js<number>(post(path, "DELETE", { id: lost.id }))).toBe(200);

    sendOverSocket("code-bot", withChatFiles("Compare these", [lost, short]));
    a.waitText("Attached file not available: lost.txt", 30_000);
    a.waitText("Not available", 30_000);
    // The Echo Model repeats its input, so `/identity` keeps this reply short.
    sendOverSocket("code-bot", withChatFiles("/identity", [long]));
    a.waitText("Read in part", 30_000);
    a.waitText("Done:", 30_000);

    a.open(`${servers.webUrl}/chat/code-bot`);
    a.waitText("Read in part", 30_000);
    const notes = a.js<string[]>(
      `[...document.querySelectorAll('[data-slot="attachment-tile"]')].map((e) => e.innerText.replace(/\\s+/g, " ").trim())`,
    );
    expect(notes).toEqual(["lost.txt Not available", "short.txt TXT · 1 KB", "long.txt Read in part"]);
    shot("M21-file-states");
  });

  const drop = (files: string, on = "main") =>
    a.js(`(() => {
      const dataTransfer = new DataTransfer();
      for (const file of [${files}]) dataTransfer.items.add(file);
      for (const type of ["dragenter", "dragover", "drop"])
        document.querySelector(${JSON.stringify(on)}).dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
      return true;
    })()`);
  const tile = (state: string) =>
    `document.querySelectorAll('[data-slot="attachment-tile"][data-file-state="${state}"]').length`;

  it("waits offline, uploads one time, refuses a large file, and opens the preview (M21)", () => {
    a.open(`${servers.webUrl}/chat/research-bot`);
    a.waitFor(`!!document.querySelector('[contenteditable="true"]')`, 30_000);
    // Count the uploads of the page.
    a.js(`(() => {
      window.uploads = 0;
      const send = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.send = function (body) { window.uploads += 1; return send.call(this, body); };
      window.dispatchEvent(new Event("offline"));
      return true;
    })()`);
    drop(
      `new File(["<b>plain</b>"], "plain.txt", { type: "text/plain" }), new File([new Uint8Array(5 * 1024 * 1024 + 1)], "large.pdf", { type: "application/pdf" })`,
    );
    a.waitText("large.pdf is over 5 MB.");
    a.waitFor(`${tile("waiting")} === 1`);
    expect(a.js<number>("window.uploads")).toBe(0);
    a.js(`window.dispatchEvent(new Event("online"))`);
    a.waitFor(`${tile("idle")} === 1`, 30_000);
    expect(a.js<number>("window.uploads")).toBe(1);
    expect(
      a.js(`(() => {
        const composer = document.querySelector('[data-slot="composer"]');
        const tile = composer.querySelector('[data-slot="attachment-tile"]');
        return [getComputedStyle(composer).borderRadius, tile.offsetHeight];
      })()`),
    ).toEqual(["20px", 64]);

    a.click('button[aria-label="Open plain.txt"]');
    a.waitFor(`document.querySelector('[data-slot="file-preview"][data-open] pre')?.textContent === "<b>plain</b>"`);
    a.press("Escape");
    a.waitFor(`!document.querySelector('[data-slot="file-preview"]')`);

    sendComposer("Read this");
    a.waitFor(
      `!!document.querySelector('[data-slot="message-scroller-viewport"] [data-slot="attachment-tile"][data-file-state="idle"]')`,
      30_000,
    );
    a.waitFor(`${tile("idle")} === 1`);
  });

  it("sends a message one time when its files are ready, and lets the User cancel (M21)", () => {
    const button = (name: string) => `document.querySelector('button[aria-label="${name}"]')`;
    const inComposer = (text: string) =>
      `document.querySelector('[contenteditable="true"]')?.textContent === ${JSON.stringify(text)}`;
    /** User messages in the thread, not the text in the sidebar or the Composer. */
    const sent = (text: string) =>
      `[...document.querySelectorAll('[data-slot="chat-message"][data-sender="user"]')].filter((m) => m.textContent.includes(${JSON.stringify(text)})).length`;
    const height = `document.querySelector('[data-slot="composer"]').getBoundingClientRect().height`;
    a.open(`${servers.webUrl}/chat/research-bot`);
    a.waitFor(`!!document.querySelector('[contenteditable="true"]')`, 30_000);
    // Each upload waits until `release()`. The page stays open, so this holds for the full test.
    a.js(`(() => {
      const send = XMLHttpRequest.prototype.send;
      const held = [];
      window.release = () => { for (const go of held.splice(0)) go(); return true; };
      window.held = held;
      XMLHttpRequest.prototype.send = function (body) { held.push(() => send.call(this, body)); };
      return true;
    })()`);

    // Cancel: the text and the file stay, and the end of the upload sends nothing.
    drop(`new File(["one"], "one.txt", { type: "text/plain" })`);
    a.waitFor("window.held.length === 1");
    a.typeInComposer("Read file one");
    const before = a.js<number>(height);
    a.press("Enter");
    a.waitFor(`!!${button("Cancel send")}`);
    expect(a.js<number>(height)).toBe(before);
    // A quick click after Send does nothing, so click until the button changes.
    a.waitFor(`(${button("Cancel send")}?.click(), !!${button("Send")})`);
    a.waitFor(inComposer("Read file one"));
    a.js("window.release()");
    // Only the Composer: the thread has tiles of sent files too.
    a.waitFor(
      `document.querySelectorAll('[data-slot="composer"] [data-slot="attachment-tile"][data-file-state="idle"]').length === 1`,
      30_000,
    );
    expect(a.js<number>(sent("Read file one"))).toBe(0);

    // Send during the next upload.
    drop(`new File(["two"], "two.txt", { type: "text/plain" })`);
    a.waitFor("window.held.length === 1");
    a.press("Enter");
    a.waitFor(`!!${button("Cancel send")}`);
    expect(a.js<number>(sent("Read file one"))).toBe(0);
    drop(`new File(["late"], "late.txt", { type: "text/plain" })`);
    a.waitText("Your message waits for its files. Cancel it to add more.");
    a.js("window.release()");
    a.waitFor(`${sent("Read file one")} === 1`, 30_000);
    a.waitFor(inComposer(""));
    expect(a.js<string>("document.body.innerText")).not.toContain("late.txt");

    // The User opens another chat. The message goes out from there.
    const open = (name: string, path: string) => {
      a.js(
        `([...document.querySelectorAll('[data-slot="sidebar-row"][data-kind="bot"]')].find((r) => r.innerText.trim().startsWith(${JSON.stringify(name)})).click(), true)`,
      );
      a.waitFor(`location.pathname === ${JSON.stringify(path)}`);
    };
    drop(`new File(["three"], "three.txt", { type: "text/plain" })`);
    a.waitFor("window.held.length === 1");
    a.typeInComposer("Read file three");
    a.press("Enter");
    a.waitFor(`!!${button("Cancel send")}`);
    open("Code Bot", "/chat/code-bot");
    // The first chat is gone, so only the other socket can send.
    a.waitFor(`!${button("Cancel send")} && !!document.querySelector('[contenteditable="true"]')`);
    a.js("window.release()");
    const messages = `fetch("/api/bots/research-bot/messages").then((r) => r.text()).then((t) => t.split("three.txt").length > 1)`;
    a.waitFor(messages, 30_000);
    open("Research Bot", "/chat/research-bot");
    a.waitFor(`${sent("Read file three")} === 1`, 30_000);
    a.waitFor(inComposer(""));
    expect(a.js<number>(sent("Read file three"))).toBe(1);

    // `Edit` shows when the Bot is done. A second copy would be there by now.
    a.messageAction("user", "Edit");
    a.waitFor(inComposer("Read file three"));
    expect(a.js<number>(sent("Read file one"))).toBe(1);
    expect(a.js<number>(sent("Read file three"))).toBe(1);
    drop(`new File(["late"], "late.txt", { type: "text/plain" })`);
    a.waitText("Send or cancel your edit first.");
  });

  it("names a file in the text, restores it with Undo, and keeps it after a reload (M21)", () => {
    const composer = `document.querySelector('[data-slot="composer"]')`;
    const tiles = `${composer}.querySelectorAll('[data-slot="attachment-tile"][data-file-state="idle"]').length`;
    const names = `[...${composer}.querySelectorAll(".db-mention")].map((e) => e.textContent).join()`;
    const text = `${composer}.querySelector('[contenteditable="true"]').textContent.trim()`;
    a.open(`${servers.webUrl}/chat/code-bot`);
    a.waitFor(`!!document.querySelector('[contenteditable="true"]')`, 30_000);
    drop(
      `new File(["first"], "same.txt", { type: "text/plain" }), new File(["second"], "same.txt", { type: "text/plain" })`,
    );
    a.waitFor(`${tiles} === 2`, 30_000);
    expect(a.js<string>(text)).toBe("");
    a.typeInComposer("Is @");
    a.waitFor(`document.querySelectorAll('[role="option"]')[1]?.textContent.startsWith("same.txt")`);
    a.press("ArrowDown");
    a.press("Enter");
    a.waitFor(`${names} === "same.txt"`);

    // The User drags the first tile to the end of the text.
    a.js(`(() => {
      const tile = ${composer}.querySelector('[data-slot="attachment-tile"]');
      const editor = ${composer}.querySelector('[contenteditable="true"]');
      const range = document.createRange();
      range.selectNodeContents(editor.lastElementChild);
      const end = range.getBoundingClientRect();
      const dataTransfer = new DataTransfer();
      const fire = (on, type) => on.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, clientX: end.right - 1, clientY: (end.top + end.bottom) / 2 }));
      fire(tile, "dragstart"); fire(editor, "dragover"); fire(editor, "drop"); fire(tile, "dragend");
      return true;
    })()`);
    a.waitFor(`${names} === "same.txt,same.txt"`);
    const full = a.js<string>(text);

    a.click('[data-slot="composer"] button[aria-label="Remove same.txt"]');
    a.waitText("same.txt removed");
    a.waitFor(`${names} === "same.txt"`);
    a.clickButton("Undo");
    a.waitFor(`${names} === "same.txt,same.txt" && ${tiles} === 2`);
    expect(a.js<string>(text)).toBe(full);

    // `Remove` took the focus from the Composer.
    a.js(`(${composer}.querySelector('[contenteditable="true"]').focus(), true)`);
    a.press("Enter");
    // The Model gets each name at its position, and knows which file it is.
    a.waitText('Is [attached file "same.txt (file 2)"] [attached file "same.txt (file 1)"]', 30_000);
    a.open(`${servers.webUrl}/chat/code-bot`);
    const sent = `[...document.querySelectorAll('[data-sender="user"]')].at(-1)`;
    a.waitFor(`${sent}?.querySelectorAll("[data-file-name]").length === 2`, 30_000);
    a.js(`(${sent}.querySelector("[data-file-name]").click(), true)`);
    a.waitFor(`document.querySelector('[data-slot="file-preview"][data-open] pre')?.textContent === "second"`);
    shot("M21-file-names");
  });

  it("sends files in a Group, a Channel, and a Thread (#51)", () => {
    const composer = (within: string) => `document.querySelector('${within} [data-slot="composer"]')`;
    const ready = (within: string) =>
      `${composer(within)}?.querySelectorAll('[data-slot="attachment-tile"][data-file-state="idle"]').length`;
    const group = a.js<string>(
      `fetch("/api/groups", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "File readers", bots: ["chief-of-staff", "research-bot"], responderMode: "all", roundLimit: 20 }) }).then((r) => r.json()).then((g) => g.id)`,
    );
    a.open(`${servers.webUrl}/groups/${group}`);
    a.waitFor(`!!document.querySelector('[contenteditable="true"]')`, 30_000);
    drop(`new File(["group-body"], "group.txt", { type: "text/plain" })`);
    a.waitFor(`${ready("main")} === 1`, 30_000);
    a.typeInComposer("Is @");
    a.waitFor(`document.querySelector('[role="option"]')?.textContent.startsWith("group.txt")`);
    a.press("Enter");
    a.waitFor(`!document.querySelector('[role="option"]') && !!document.querySelector("main .db-mention")`);
    a.press("Enter");
    // Both Bots read the file: the second answer also repeats the first one. The text has the File Name.
    a.waitFor(`document.querySelector("main").innerText.split("group-body").length === 4`, 60_000);
    a.waitFor(`document.querySelector('[data-sender="user"] [data-file-name]')?.textContent === "group.txt"`);
    a.js(`(document.querySelector('[data-sender="user"] [data-file-name]').click(), true)`);
    a.waitFor(`document.querySelector('[data-slot="file-preview"][data-open] pre')?.textContent === "group-body"`);
    a.press("Escape");
    a.waitFor(`!document.querySelector('[data-slot="file-preview"]')`);
    shot("I3-group-files");

    // A message with only a file opens a Thread.
    a.open(`${servers.webUrl}/channels/pricing-desk`);
    a.waitFor(`!!document.querySelector('[contenteditable="true"]')`, 30_000);
    drop(`new File(["channel-body"], "channel.txt", { type: "text/plain" })`);
    a.waitFor(`${ready("main")} === 1`, 30_000);
    a.js(`(${composer("main")}.querySelector('[contenteditable="true"]').focus(), true)`);
    a.press("Enter");
    const summary = `document.querySelector('[data-slot="message-scroller-viewport"] button[aria-label="Open channel.txt"]')?.closest('[data-slot="message-scroller-item"]').querySelector('[data-slot="reply-summary"]')`;
    a.waitFor(`!!${summary}`, 60_000);
    a.js(`(${summary}.click(), true)`);

    // A drop on the Thread Panel goes to the Thread, not to the Channel.
    const panel = '[data-slot="right-panel"]';
    a.waitFor(`document.querySelector('${panel}')?.innerText.includes("channel-body") && !!${composer(panel)}`, 30_000);
    drop(`new File(["thread-body"], "thread.txt", { type: "text/plain" })`, panel);
    a.waitFor(`${ready(panel)} === 1`, 30_000);
    expect(a.js<number>(ready("main"))).toBe(0);
    a.js(`(${composer(panel)}.querySelector('[contenteditable="true"]').focus(), true)`);
    a.press("Enter");
    a.waitFor(`document.querySelector('${panel}').innerText.includes("thread-body")`, 60_000);
    shot("I5-thread-files");
  });

  it("has reactions and steps in a Group, and no message is cut on a phone (#52)", () => {
    const group = a.js<string>(
      `fetch("/api/groups", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Reactions", bots: ["chief-of-staff", "research-bot"], responderMode: "lead" }) }).then((r) => r.json()).then((g) => g.id)`,
    );
    const url = `${servers.webUrl}/groups/${group}`;
    const count = `fetch("/api/groups/${group}/state").then((r) => r.json()).then((s) => [s.messages.length, s.round.count, s.working.length].join())`;
    a.open(url);
    a.waitFor(`!!document.querySelector('[contenteditable="true"]')`, 30_000);
    a.js(send(`/api/groups/${group}/messages`, { text: "/read prices" }));
    const answered = `document.querySelector("main").innerText.includes("Done:")`;
    a.waitFor(answered, 60_000);
    a.messageAction("bot", "Show steps");
    a.waitFor(`!!document.querySelector('main [data-slot="worked-trace"]')`);
    shot("I3-group-steps");
    a.waitFor(`${count}.then((c) => c.endsWith(",0"))`);
    const before = a.js<string>(count);

    // The second page is open before the reaction, and gets it without a reload.
    a.newTab("reactions", url);
    a.waitFor(answered, 30_000);
    // The page also needs its live connection.
    execFileSync("sleep", ["2"]);
    a.switchTab("t1");
    a.js(
      `([...document.querySelectorAll('main [data-sender="bot"] [data-slot="message-actions"]')].at(-1).dispatchEvent(new KeyboardEvent("keydown", { key: "e", bubbles: true })), true)`,
    );
    a.clickButton("React 👍");
    const mine = `!!document.querySelector('main [data-slot="message-reactions"] button[aria-label="You reacted 👍. Remove"]')`;
    a.waitFor(mine);
    a.switchTab("reactions");
    a.waitFor(mine, 30_000);
    a.open(url);
    a.waitFor(mine, 30_000);
    // No Bot answers the reaction.
    execFileSync("sleep", ["2"]);
    expect(a.js<string>(count)).toBe(before);
    a.switchTab("t1");

    const long = `Here is the output\n\n\`\`\`\n${"column ".repeat(60)}\n\`\`\`\n\n${"x".repeat(300)}`;
    a.js(send(`/api/groups/${group}/messages`, { text: long }));
    const thread = a.js<string>(
      `${send("/api/channels/pricing-desk/threads", { markdown: long })}.then((r) => r.threadId)`,
    );
    a.viewport(390, 844);
    for (const [name, path, area] of [
      ["I3-group-390", `/groups/${group}`, "main"],
      ["I4-channel-390", "/channels/pricing-desk", "main"],
      ["I5-thread-390", `/channels/pricing-desk?thread=${thread}`, '[data-slot="right-panel"]'],
    ] as const) {
      a.open(`${servers.webUrl}${path}`);
      a.waitFor(`!!document.querySelector('${area} [data-sender="user"] pre')`, 30_000);
      const outside = a.js<string[]>(
        `[...document.querySelectorAll('${area} [data-slot="bubble"]')].map((b) => b.getBoundingClientRect()).filter((r) => r.left < 15.5 || r.right > innerWidth - 15.5).map((r) => r.left + " to " + r.right)`,
      );
      expect(outside, name).toEqual([]);
      shot(name);
    }
    a.viewport(1440, 900);
  });
});
