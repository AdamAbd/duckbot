import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { withChatFiles, type ChatFile } from "@duckbot/domain";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * Phase 2 Wave A screens (lane I) in a real browser against real workerd: Contacts Panel sections,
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

  it("creates a Bot from the new dialog and lists it under Bots (I1)", () => {
    a.clickButton("New group or channel");
    a.waitText("New Bot");
    a.fill("#new-name", "Research Bot");
    a.fill("#new-description", "Finds sources and checks facts.");
    shot("I1-new-bot");
    a.clickButton("Create");
    a.waitFor(`location.pathname === "/chat/research-bot"`, 30_000);
    a.waitFor(`!!document.querySelector('section[aria-label="Bots"]')`);
    expect(a.js<string>(`document.querySelector('section[aria-label="Bots"]').innerText`)).toContain("Research Bot");
    expect(a.js<number>(post("/api/bots", "POST", { name: "Code Bot", character: "code-bot" }))).toBeLessThan(300);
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
    a.waitText("Handed to Research Bot", 30_000);
    a.waitFor(
      `[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Reassign") && [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Pause")`,
    );
    shot("I2-handoff");
    a.clickButton("Pause");
    a.waitFor(`!document.body.innerText.includes("Handed to Research Bot")`, 30_000);
  });

  it("runs a Group: intros, chips, Echo replies, Round Limit (I3, I10)", () => {
    a.open(`${servers.webUrl}/chat/chief-of-staff?new=group`);
    a.waitText("New Group", 30_000);
    a.fill("#new-name", "Launch team");
    a.click("#member-chief-of-staff");
    a.click("#member-research-bot");
    a.clickButton("Create");
    a.waitFor(`location.pathname.startsWith("/groups/")`, 30_000);
    a.waitText("I lead this Group", 30_000);
    expect(a.js<string>(`document.querySelector('section[aria-label="Groups"]')?.innerText ?? ""`)).toContain(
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
    a.clickButton("Create");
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

  it("shows Channel replies on Desk and opens the Thread (I6)", () => {
    a.open(`${servers.webUrl}/desk`);
    a.waitText("New replies in #pricing-desk", 60_000);
    shot("I6-desk-channel-reply");
    a.js(
      `[...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Open chat").find((b) => b.closest("article, [data-slot]")?.innerText.includes("#pricing-desk"))?.click() ?? [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Open chat").click()`,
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
      `[...document.querySelectorAll('[data-slot="message-attachment"]')].map((e) => e.innerText.replace(/\\s+/g, " ").trim())`,
    );
    expect(notes).toEqual(["lost.txt Not available", "short.txt 1 KB", "long.txt Read in part"]);
    shot("M21-file-states");
  });
});
