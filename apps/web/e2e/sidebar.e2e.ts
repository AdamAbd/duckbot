import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createApiClient, type ApiClient } from "@duckbot/data";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * The one sidebar (M20-7) in a real browser: last conversation, draft, hide and show, and no cut or
 * covered control from 390 px to 1440 px. Screenshots: set SIDEBAR_SHOTS=<dir>.
 */

const COS = "chief-of-staff";
const LONG_NAME = "Quarterly finance reporter for the whole international team";
const SHOTS = process.env["SIDEBAR_SHOTS"];
const email = `sidebar-${Date.now()}@example.com`;
const password = "password-e2e-1234";

let servers: Servers;
let a: Browser;
let api: ApiClient;
let pages: { name: string; path: string; ready: string }[] = [];

function shot(name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  a.screenshot(join(SHOTS, `${name}.png`));
}

/** Names of the visible controls that the window or another element cuts or covers. */
const BAD_CONTROLS = `(() => {
  const dialog = document.querySelector('[role="dialog"]');
  const bad = [];
  for (const el of (dialog ?? document).querySelectorAll('button, a[href], input, [role="combobox"], [contenteditable="true"]')) {
    let box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    if (!box.width || !box.height || style.visibility !== "visible" || el.closest("[inert]") || el.closest('[aria-hidden="true"]')) continue;
    const x = box.left + box.width / 2;
    let y = box.top + box.height / 2;
    let scrolled = false;
    let viewport;
    for (let up = el.parentElement; up; up = up.parentElement) {
      const s = getComputedStyle(up);
      const r = up.getBoundingClientRect();
      if (/auto|scroll/.test(s.overflowY)) {
        if (y < r.top || y > r.bottom) scrolled = true;
        if (up.scrollHeight > up.clientHeight && (box.top < r.top || box.bottom > r.bottom)) viewport = up;
      }
      if (/auto|scroll/.test(s.overflowX) && up.scrollWidth > up.clientWidth && (box.left < r.left || box.right > r.right)) scrolled = true;
    }
    if (scrolled) continue;
    // A row can straddle the scroll boundary. Check the whole control after scrolling it into view.
    const start = viewport?.scrollTop;
    if (viewport) {
      const r = viewport.getBoundingClientRect();
      viewport.scrollTop += y - (r.top + r.bottom) / 2;
      box = el.getBoundingClientRect();
      y = box.top + box.height / 2;
    }
    const top = document.elementFromPoint(x, y);
    const bounds = viewport?.getBoundingClientRect();
    const cut = box.left < -1 || box.right > innerWidth + 1 ||
      box.top < Math.max(0, bounds?.top ?? 0) - 1 || box.bottom > Math.min(innerHeight, bounds?.bottom ?? innerHeight) + 1;
    if (viewport) viewport.scrollTop = start;
    if (cut || !top || !(el.contains(top) || top.contains(el))) bad.push((cut ? "cut: " : "covered: ") + (__name(el) || el.outerHTML.slice(0, 120)));
  }
  return bad;
})()`;

const go = (path: string, ready: string) => {
  a.open(servers.webUrl + path);
  a.waitFor(ready, 60_000);
  // A transition can start another one. A scroll animation never ends, so only time-based ones count.
  a.js(`(async () => {
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    const moving = () => document.getAnimations().some((anim) => anim.timeline === document.timeline &&
      anim.playState === "running" && anim.effect?.getComputedTiming().iterations !== Infinity);
    const end = performance.now() + 5000;
    await document.fonts.ready;
    await frame();
    while (moving() && performance.now() < end) await frame();
    await frame();
    return true;
  })()`);
};
/** Desk has no text that is always there. */
const DESK_READY = `!!document.querySelector('button[aria-label="Filter Desk"]')`;
const text = (value: string) => `document.body.innerText.includes(${JSON.stringify(value)})`;
const until = async (fn: () => Promise<boolean>) => {
  for (let i = 0; i < 150; i++) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Timed out waiting for the sample data");
};

const signIn = () => {
  a.waitText("Sign in to Duck Bot", 90_000);
  a.fill("input[type=email]", email);
  a.fill("input[type=password]", password);
  a.clickButton("Sign in");
};

beforeAll(async () => {
  servers = await startServers({ webPort: 3131, emulatePort: 4131, fakePort: 4231 });
  a = openBrowser(`sidebar-${process.pid}`);
  let token: string | null = null;
  api = createApiClient({
    baseUrl: servers.webUrl,
    auth: { kind: "bearer", getToken: () => token, onToken: (next) => void (token = next) },
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", servers.webUrl);
      return fetch(input, { ...init, headers });
    },
  });
  await api.signUpEmail({ name: "Alexandra Montgomery-Featherstone", email, password });
  const model = { vendor: "openai", model: "duckbot-echo" } as const;
  await api.setModelSlots({ main: { model, effort: "medium" }, background: { model, effort: "low" }, backup: null });
  await api.saveSecret({
    name: "OPENAI_API_KEY",
    kind: "model-key",
    vendor: "openai",
    binding: { host: "api.openai.com", header: "authorization", scheme: "Bearer " },
    value: "sample-openai-key-0001",
  });
  await api.applyOnboarding({ action: "skip" });
  // The longest name, for the Top Bar.
  const longBot = await api.createBot({ name: LONG_NAME, character: "code-bot", description: "Reports the numbers." });
  await api.createBot({ name: "Research Bot", character: "research-bot", description: "Finds sources." });
  const bots = [COS, "research-bot"];
  const group = await api.createGroup({ name: "Launch team for the spring release", bots });
  const channel = await api.createChannel({ name: "pricing-desk", description: "Price checks.", bots });
  const { threadId } = await api.postThread(channel.slug, {
    markdown: "Check the price of the Pro plan",
    labels: { status: "open" },
  });
  await until(async () => (await api.getThread(channel.slug, threadId)).replies.length > 0);
  const task = await api.createTask({ bot: COS, title: "Ship the price page", labels: ["web"] });
  const composer = `!!document.querySelector('[contenteditable="true"]')`;
  pages = [
    { name: "chat", path: `/chat/${COS}`, ready: composer },
    { name: "chat-long-name", path: `/chat/${longBot.slug}`, ready: composer },
    { name: "group", path: `/groups/${group.id}`, ready: composer },
    { name: "channel", path: "/channels/pricing-desk", ready: text("Pro plan") },
    {
      name: "thread",
      path: `/channels/pricing-desk?thread=${threadId}`,
      // The Channel list also shows the reply. Below 1024 px the panel hides that list when it opens.
      ready: `!!document.querySelector('[data-slot="right-panel"]')?.innerText.includes("Echo:")`,
    },
    { name: "desk", path: "/desk", ready: DESK_READY },
    { name: "tasks", path: "/tasks", ready: text("Ship the price page") },
    {
      name: "task-details",
      path: `/tasks?task=${task.id}`,
      ready: `!!document.querySelector('[data-slot="task-panel"]')`,
    },
    { name: "routines", path: "/routines", ready: `document.querySelector("h1")?.textContent === "Routines"` },
    { name: "settings", path: "/desk?settings=account", ready: text("Add sender") },
  ];
  a.open(`${servers.webUrl}/sign-in`);
  signIn();
  a.waitFor(`location.pathname === "/chat/${COS}"`, 60_000);
}, 180_000);

afterAll(() => {
  a?.close();
  servers?.stop();
});

describe("the sidebar", () => {
  it("keeps the Sidebar and its fresh data when opening a Bot from Desk", () => {
    go("/desk", DESK_READY);
    a.waitFor(`document.querySelector('[data-slot="app-sidebar"]')?.innerText.includes("Research Bot")`);
    a.js(`(async () => { await new Promise(resolve => setTimeout(resolve, 6000)); window.sidebar = document.querySelector('[data-slot="app-sidebar"]');
      performance.clearResourceTimings();
      window.startChat = performance.now();
      const row = [...window.sidebar.querySelectorAll('[data-slot="sidebar-row"]')].find(r => r.querySelector(".truncate")?.textContent === "Research Bot");
      row.dispatchEvent(new PointerEvent("pointerdown", {bubbles:true, button:0}));
      row.click();
      return true; })()`);
    a.waitFor(
      `location.pathname === "/chat/research-bot" && !!document.querySelector('main [contenteditable="true"]')`,
    );
    const elapsed = a.js<number>("performance.now() - window.startChat");
    a.waitFor(`performance.getEntriesByType("resource").some(e => e.name.includes("/turns"))`);
    const requests = a.js<string[]>(
      `(async () => {await new Promise(resolve => setTimeout(resolve, 750)); return performance.getEntriesByType("resource").map(e => new URL(e.name).pathname).filter(p => p.startsWith("/api/")); })()`,
    );
    console.info("Desk to Bot", elapsed, requests.length, requests);
    expect(requests.filter((path) => path.endsWith("/messages"))).toHaveLength(1);
    expect(requests.length).toBeLessThanOrEqual(6);
    expect(
      requests.filter((p) => /^\/api\/(me|bots|groups|channels|conversations|desk|usage|usage\/ring)$/.test(p)),
    ).toEqual([]);
    expect(a.js("window.sidebar === document.querySelector('[data-slot=app-sidebar]')")).toBe(true);
    a.js("(history.back(),true)");
    a.waitFor(DESK_READY);
    a.js("(history.forward(),true)");
    a.waitFor(
      `location.pathname === "/chat/research-bot" && !!document.querySelector('main [contenteditable="true"]')`,
    );
    if (SHOTS) {
      for (const width of [1440, 390]) {
        a.resize(width, width === 390 ? 844 : 900);
        for (const theme of ["light", "dark"]) {
          a.js(`document.documentElement.classList.toggle("dark",${theme === "dark"})`);
          a.js(
            `(async()=>{await new Promise(r=>requestAnimationFrame(r)); await Promise.allSettled(document.getAnimations().filter(a=>a.timeline===document.timeline && a.effect?.getComputedTiming().iterations!==Infinity).map(a=>a.finished));return true;})()`,
          );
          shot(`changed-chat-${width}-${theme}`);
          if (width === 390) {
            a.clickButton("Show sidebar");
            a.waitFor('!!document.querySelector("nav[aria-label=Main]")');
            shot(`changed-sidebar-${width}-${theme}`);
            a.press("Escape");
          }
        }
      }
      a.resize(1440, 900);
    }
    a.resize(1440, 450);
    const scroll = `document.querySelector('section[aria-label=Recent]').parentElement`;
    const before = a.js<number>(`(${scroll}.scrollTop=60,${scroll}.scrollTop)`);
    expect(before).toBeGreaterThan(0);
    a.js(`(document.querySelector('nav [aria-label=Tasks]').focus(),true)`);
    a.press("Enter");
    a.waitFor(`location.pathname === "/tasks" && document.activeElement?.getAttribute("aria-current") === "page"`);
    expect(a.js(`${scroll}.scrollTop`)).toBe(before);
    a.resize(1440, 900);
    a.js("(location.reload(),true)");
    a.waitFor(
      `location.pathname === "/tasks" && document.querySelector('nav [aria-current=page]')?.textContent === "Tasks"`,
    );
  });
  it("checks the Account and Bot Panel typography", () => {
    const styles = (selector: string) =>
      a.js(
        `(() => {const s=getComputedStyle(document.querySelector('${selector}'));return [s.fontSize,s.fontWeight]})()`,
      );
    go("/desk?settings=account", text("Add sender"));
    expect.soft(styles("[role=dialog] h2")).toEqual(["16px", "600"]);
    expect.soft(styles("[role=dialog] [aria-current=page]")).toEqual(["14px", "600"]);
    expect.soft(styles("[role=dialog] [data-slot=avatar-fallback]")).toEqual(["24px", "500"]);
    // Figma: the icon of a row is in the middle, also beside two lines of text.
    const offsets = a.js<
      number[]
    >(`[...document.querySelectorAll('[role=dialog] [data-slot=list-card] [data-slot=item]')]
      .filter(row => row.querySelector(':scope > [data-slot=item-media]'))
      .map(row => { const r = row.getBoundingClientRect(), i = row.querySelector('[data-slot=item-media]').getBoundingClientRect();
        return Math.round(Math.abs(r.top + r.height / 2 - i.top - i.height / 2)); })`);
    expect.soft(offsets.length).toBeGreaterThan(3);
    expect.soft(Math.max(...offsets)).toBeLessThanOrEqual(1);
    go("/chat/research-bot?panel=profile", `!!document.querySelector("#bot-instructions")`);
    expect.soft(styles("[data-testid=bot-panel] h2")).toEqual(["16px", "600"]);
  });
  it("opens each destination, and Chat returns to the last conversation with its draft", () => {
    go("/channels/pricing-desk", text("Pro plan"));
    expect(a.js<number>(`document.querySelector('[data-slot="app-sidebar"]').getBoundingClientRect().width`)).toBe(300);
    a.typeInComposer("Draft for the channel");
    for (const [name, path] of [
      ["Desk", "/desk"],
      ["Tasks", "/tasks"],
      ["Routines", "/routines"],
    ] as const) {
      a.clickButton(name);
      a.waitFor(`location.pathname === "${path}"`);
    }
    a.clickButton("Chat");
    a.waitFor(`location.pathname === "/channels/pricing-desk"`);
    a.waitFor(`document.querySelector('[contenteditable="true"]')?.innerText.includes("Draft for the channel")`);
  });

  it("shows the last message and unread count, and an open page makes the count zero on every Surface", async () => {
    // `api` is a second Surface of the same User.
    const channel = async () => (await api.listConversations()).find((c) => c.kind === "channel")!;
    const { id: channelId } = await api.getChannel("pricing-desk");
    const { threads } = await api.channelState("pricing-desk");
    go("/tasks", text("Ship the price page"));
    await api.postReply("pricing-desk", threads.at(-1)!.id, { markdown: "One more question" });
    await until(async () => (await channel()).unread > 0);
    expect(await channel()).toMatchObject({ id: channelId, lastMessage: { text: expect.stringContaining("Echo:") } });
    const row = `[...document.querySelectorAll('[data-slot="sidebar-row"]')].find((r) => r.innerText.includes("pricing-desk"))`;
    a.waitFor(`/\\d\\d:\\d\\d/.test(${row}?.innerText) && !!${row}.querySelector('[data-slot="count-badge"]')`, 30_000);
    shot("unread-1440");
    go("/channels/pricing-desk", text("Pro plan"));
    await until(async () => (await channel()).unread === 0);
    a.waitFor(`!${row}.querySelector('[data-slot="count-badge"]')`);
  });

  it("shows Needs your Approval until the answer", async () => {
    await api.updatePolicy("research-bot", { preset: "ask-for-changes" });
    go("/chat/research-bot", `!!document.querySelector('[contenteditable="true"]')`);
    a.typeInComposer("/send lina@example.com Hello");
    a.press("Enter");
    const waiting = `document.querySelector('[data-slot="app-sidebar"]').innerText.includes("Needs your Approval")`;
    a.waitFor(waiting, 30_000);
    shot("approval-1440");
    const [approval] = await api.listApprovals("research-bot", "pending");
    await api.resolveApproval("research-bot", approval!.id, { approved: false });
    a.waitFor(`!${waiting}`, 30_000);
    expect((await api.listConversations()).some((c) => c.needsApproval)).toBe(false);
  });

  it("gives a second User only the conversations of that User", async () => {
    let token: string | null = null;
    const other = createApiClient({
      baseUrl: servers.webUrl,
      auth: { kind: "bearer", getToken: () => token, onToken: (next) => void (token = next) },
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("origin", servers.webUrl);
        return fetch(input, { ...init, headers });
      },
    });
    await other.signUpEmail({ name: "Sam", email: `other-${email}`, password });
    const mine = await api.listConversations();
    const theirs = await other.listConversations();
    expect(theirs.map((c) => [c.kind, c.unread, c.needsApproval])).toEqual([["bot", 0, false]]);
    expect(mine.map((c) => c.id)).not.toContain(theirs[0]!.id);
    for (const c of mine)
      await expect(other.readConversation(c.kind, c.id, new Date().toISOString())).rejects.toMatchObject({
        status: 404,
      });
  });

  it("remembers that the User hid it, and the keyboard shows it again", () => {
    go("/tasks", text("Ship the price page"));
    a.clickButton("Hide sidebar");
    go("/desk", DESK_READY);
    expect(a.js<string[]>(BAD_CONTROLS)).toEqual([]);
    shot("hidden-1440");
    a.js(`(document.querySelector('button[aria-label="Show sidebar"]').focus(), true)`);
    a.press("Enter");
    a.waitFor(`!!document.querySelector('nav[aria-label="Main"]')`);
    expect(a.js<string>(`document.activeElement.getAttribute("aria-label")`)).toBe("Hide sidebar");
  });

  // A 1440 × 900 window at 200% zoom has a 720 × 450 CSS viewport.
  it.each([390, 720, 768, 900, 1024, 1440])("cuts and covers no control at %i px", (width) => {
    a.viewport(width, width === 390 ? 844 : width === 720 ? 450 : 900);
    const found: Record<string, string[]> = {};
    for (const page of pages) {
      go(page.path, page.ready);
      const bad = a.js<string[]>(BAD_CONTROLS);
      if (bad.length) found[page.name] = bad;
      if (width !== 768 && width !== 1024) shot(`${page.name}-${width}`);
      if (SHOTS && (width === 390 || width === 1440) && ["group", "channel", "thread"].includes(page.name)) {
        a.waitFor(`!!document.querySelector('[data-slot="chat-message"]')`);
        for (const theme of ["light", "dark"]) {
          a.js(`document.documentElement.classList.toggle("dark",${theme === "dark"})`);
          a.js("(async()=>{await new Promise(r=>setTimeout(r,300));return true})()");
          shot(`${page.name}-${width}-${theme}`);
        }
        console.info(
          "Chat measurements",
          page.name,
          width,
          a.js(
            `[...document.querySelectorAll('[data-slot="composer"],[data-slot="chat-message"],[data-slot="right-panel"]')].slice(-6).map(e=>[e.dataset.slot,e.offsetWidth,e.offsetHeight,getComputedStyle(e).padding,getComputedStyle(e).fontSize,getComputedStyle(e).gap])`,
          ),
        );
      }
      if (page.name === "settings" && width === 390) {
        // Test the sender action even when the email addresses wrap and push it below the fold.
        a.js(`[...document.querySelectorAll("button")].find(b => __name(b) === "Add sender")
          .scrollIntoView({ block: "center", behavior: "instant" }) ?? true`);
        expect(a.js<string[]>(BAD_CONTROLS)).toEqual([]);
      }
    }
    a.viewport(1440, 900);
    expect(found).toEqual({});
  });

  it.each([390, 1440])("the Top Bar shows the Bot and its Model, or the page title, at %i px", (width) => {
    a.viewport(width, width === 390 ? 844 : 900);
    const box = (selector: string) =>
      a.js<{ left: number; right: number }>(
        `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { left: r.left, right: r.right }; })()`,
      );
    const pill = '[data-slot="top-bar"] [data-slot="bot-identity"]';
    const pillText = (value: string) =>
      `document.querySelector('${pill}')?.innerText.includes(${JSON.stringify(value)})`;
    const page = (name: string) => pages.find((p) => p.name === name)!;

    go(page("chat-long-name").path, pillText("Echo"));
    // Work is the first action: the pill ends before it.
    expect(box(pill).right).toBeLessThan(box('button[aria-label="Work"]').left);
    if (width === 390) expect(box('button[aria-label="Show sidebar"]').right).toBeLessThanOrEqual(box(pill).left);
    a.click('button[aria-label="Work"]');
    a.waitFor(`location.search.includes("panel=work") && !!document.querySelector('[data-testid="work-panel"]')`);
    go(page("chat").path, pillText("Echo"));
    a.click(pill);
    a.waitFor(`location.search.includes("panel=profile")`);

    go(page("group").path, pillText("2 Bots"));
    expect(box(pill).right).toBeLessThan(box('[data-slot="top-bar-actions"] > *').left);
    go(page("channel").path, pillText("pricing-desk"));
    for (const [name, title] of [
      ["desk", "Desk"],
      ["tasks", "Tasks"],
      ["routines", "Routines"],
    ] as const) {
      go(page(name).path, page(name).ready);
      expect(a.js<string>(`document.querySelector('[data-slot="top-bar"] h1').textContent`)).toBe(title);
    }
    a.viewport(1440, 900);
  });

  it("Work keeps the draft and the scroll position, and stops the work", () => {
    const viewport = `document.querySelector('[data-slot="message-scroller-viewport"]')`;
    const panel = `document.querySelector('[data-testid="work-panel"]')`;
    const draft = `document.querySelector('[contenteditable="true"]').textContent`;
    const settle = () => a.js(`new Promise((r) => setTimeout(() => r(true), 400))`);
    go(pages.find((p) => p.name === "chat")!.path, `!!document.querySelector('[contenteditable="true"]')`);
    a.typeInComposer(`Start ${"long text ".repeat(250)}`);
    a.press("Enter");
    a.waitText("Echo: Start", 60_000);
    a.typeInComposer("Draft that stays");
    for (const width of [1440, 390]) {
      a.viewport(width, width === 390 ? 844 : 900);
      settle();
      // The wheel tells the thread that the User scrolls. Without it, the thread goes back to the last message.
      a.js(
        `(${viewport}.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: -100 })), (${viewport}.scrollTop = 200), true)`,
      );
      settle();
      expect(a.js<number>(`${viewport}.scrollTop`)).toBe(200);
      a.click('button[aria-label="Work"]');
      a.waitFor(`!!${panel} && ${text("Not working right now")}`);
      settle();
      a.click('button[aria-label="Close"]');
      a.waitFor(`!${panel}`);
      settle();
      expect(a.js<number>(`${viewport}.scrollTop`)).toBe(200);
      expect(a.js<string>(draft)).toBe("Draft that stays");
    }
    a.viewport(1440, 900);
    // Last: after a stopped turn the Echo Model runs the unanswered `/slowstep` again on the next message.
    a.js(`(${viewport}.scrollTop = ${viewport}.scrollHeight, true)`);
    a.click('[contenteditable="true"]');
    a.press(process.platform === "darwin" ? "Meta+a" : "Control+a");
    a.press("Backspace");
    a.waitFor(`${draft} === ""`);
    a.typeInComposer("/slowstep 60");
    a.press("Enter");
    a.click('button[aria-label="Work"]');
    a.waitFor(`!!${panel} && ${panel}.innerText.includes("Working for")`, 30_000);
    a.js(`([...${panel}.querySelectorAll("button")].find((b) => b.textContent.trim() === "Stop").click(), true)`);
    a.waitFor(`${panel}.querySelector('[role="status"]')?.textContent === "Stopped"`, 10_000);
    a.click('button[aria-label="Close"]');
    go("/desk", DESK_READY);
  });

  it("the Top Bar shows the Backup Model when it answers", async () => {
    const backup = { model: { vendor: "openai", model: "duckbot-echo" }, effort: "medium" } as const;
    await api.setBotBrain("research-bot", { agent: "codex", backup });
    const detail = `document.querySelector('[data-slot="bot-detail"]')?.textContent`;
    go("/chat/research-bot", `${detail} === "Codex"`);
    // No computer has Codex, so the Backup Model answers.
    a.typeInComposer("Hello");
    a.press("Enter");
    a.waitFor(`${detail} === "Echo · Backup"`);
    a.waitFor(`document.querySelector('[data-slot="top-bar"] [data-slot="duck-avatar"]').dataset.state === "idle"`);
    shot("backup-1440");
    go("/chat/research-bot", `${detail} === "Echo · Backup"`);
    await api.setBotBrain("research-bot", {});
    go("/chat/research-bot", `${detail} === "Echo"`);
  });

  it("starts hidden in a narrow window, opens over the page, and closes after a choice", () => {
    a.viewport(390, 844);
    go("/desk", DESK_READY);
    expect(a.js<boolean>(`!!document.querySelector('nav[aria-label="Main"]')`)).toBe(false);
    a.clickButton("Show sidebar");
    a.waitFor(`!!document.querySelector('nav[aria-label="Main"]')`);
    expect(a.js<string[]>(BAD_CONTROLS)).toEqual([]);
    shot("open-390");
    a.click('button[aria-label="Account menu"]');
    a.waitFor(`document.querySelectorAll('[role="menuitem"]').length === 3`);
    const inside = `(() => { const r = document.querySelector('[role="menu"]').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0; })()`;
    expect(a.js<boolean>(inside)).toBe(true);
    a.press("Escape");
    a.waitFor(`!document.querySelector('[role="menu"]')`);
    a.clickButton("Tasks");
    a.waitFor(`location.pathname === "/tasks" && !document.querySelector('nav[aria-label="Main"]')`);
    a.viewport(1440, 900);
  });

  it("keeps the visible message when a Group, Channel or Thread loads one older page", async () => {
    const group = await api.createGroup({ name: "Field notes", bots: [COS, "research-bot"], responderMode: "mention" });
    const { slug } = await api.createChannel({ name: "field-notes", bots: [COS] });
    await api.setChannelSubscriptions(slug, COS, { subscriptions: [] });
    const { threadId } = await api.postThread(slug, { markdown: "Opening note" });
    for (let n = 1; n <= 53; n++) {
      await api.postGroupMessage(group.id, "Group note " + n);
      await api.postThread(slug, { markdown: "Channel note " + n });
      await api.postReply(slug, threadId, { markdown: "Thread note " + n });
    }
    const replies = (await api.getThread(slug, threadId)).replies;
    expect(replies).toHaveLength(53);
    for (const [kind, path] of [
      ["Group", "/groups/" + group.id],
      ["Channel", "/channels/" + slug],
      ["Thread", "/channels/" + slug + "?thread=" + threadId],
    ] as const) {
      const view = `document.querySelector('${kind === "Thread" ? '[data-slot="right-panel"]' : "main"} [data-slot="message-scroller-viewport"]')`;
      go(path, `${view}?.textContent.includes("${kind} note 53") && ${view}.scrollTop>100`);
      expect(
        a.js(
          `[...${view}.querySelectorAll("[data-message-id]")].filter(item=>item.textContent.includes("${kind} note ")).length`,
        ),
      ).toBe(50);
      const before = a.js<number>(`(()=>{
        const view=${view};
        performance.clearResourceTimings();
        window.anchor=[...view.querySelectorAll("[data-message-id]")].find(item=>item.textContent.includes("${kind} note 4"));
        view.dispatchEvent(new WheelEvent("wheel",{deltaY:-500,bubbles:true}));
        view.scrollTop=0;
        const top=window.anchor.getBoundingClientRect().top;
        window.offsets=[];
        const sample=()=>{
          window.offsets.push(window.anchor.getBoundingClientRect().top-top);
          if(window.offsets.length<90)requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
        return top;
      })()`);
      a.waitFor(`${view}.textContent.includes("Start of chat")`);
      const after = a.js<number>(
        `(async()=>{await new Promise(r=>setTimeout(r,500));return window.anchor.getBoundingClientRect().top})()`,
      );
      console.info(kind, "anchor", before, after, a.js("window.offsets"));
      expect(Math.abs(after - before), kind).toBeLessThan(3);
      expect(a.js<number>("Math.max(...window.offsets.map(Math.abs))"), kind).toBeLessThan(3);
      expect(
        a.js(
          `performance.getEntriesByType("resource").filter(e=>new URL(e.name).searchParams.get("page")?.startsWith("before:")).length`,
        ),
      ).toBe(1);
      if (kind === "Thread") expect(a.js(`${view}.textContent.includes("53 replies")`)).toBe(true);
      shot(kind + "-older");
    }
    const panel = "document.querySelector('[data-slot=\"right-panel\"]')";
    go(
      `/channels/${slug}?thread=${threadId}&message=${replies[1]!.id}`,
      `${panel}?.textContent.includes("Return to latest")`,
    );
    a.waitFor(
      `[...${panel}.querySelectorAll("[data-message-id]")].some(el=>el.dataset.messageId==="${replies[1]!.id}"&&el.getBoundingClientRect().top>0&&el.getBoundingClientRect().bottom<innerHeight)`,
    );
    a.js(`([...${panel}.querySelectorAll("button")].find(b=>__name(b)==="Return to latest").click(),true)`);
    a.waitFor(`${panel}.textContent.includes("Thread note 53")`);
  }, 120_000);

  it("the start and the page after sign-in open the last conversation, or the Chief of Staff", async () => {
    const composer = `!!document.querySelector('[contenteditable="true"]')`;
    const channel = await api.createChannel({ name: "old-news", description: "", bots: [COS, "research-bot"] });
    go("/channels/old-news", composer);
    a.waitFor(`Object.values(localStorage).includes("/channels/old-news")`);
    // Leave the page first, so that the wait does not match the old address.
    go("/desk", DESK_READY);
    a.open(`${servers.webUrl}/`);
    a.waitFor(`location.pathname === "/channels/old-news" && ${composer}`, 60_000);
    // The session ends, but the User does not sign out.
    a.js(`fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
      .then((r) => { if (!r.ok) throw new Error("sign-out " + r.status); return true; })`);
    a.open(`${servers.webUrl}/`);
    signIn();
    a.waitFor(`location.pathname === "/channels/old-news" && ${composer}`, 60_000);
    await api.updateChannel(channel.slug, { archived: true });
    a.open(`${servers.webUrl}/`);
    a.waitFor(`location.pathname === "/chat/${COS}" && ${composer}`, 60_000);
  });
});
