import { emailLoading } from "../../web/e2e/email-loading";
import { liveCall, prepareLiveCall } from "../../web/e2e/live-call";
import { createServer as createNetServer } from "node:net";
import { fileURLToPath } from "node:url";
import { createApiClient } from "@duckbot/data";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import {
  keepsDraftAfterRefusal,
  keepsDraftOnStyleRollback,
  keepsPlaceAfterStop,
  sendsOnceAfterReconnect,
  startsAboveTheComposer,
} from "../../web/e2e/chat-states";
import { openBrowser, type Browser } from "../../web/e2e/f1-browser";
import { processGroup, startServers, type Servers } from "../../web/e2e/servers";

/**
 * Linux Desktop E2E: boots the local backend (`startServers` with `@emulators/ai` + fakes)
 * and the Desktop Vite SPA on an ephemeral free port with `VITE_DUCKBOT_API_URL=<webUrl>`.
 *
 * Covers:
 * 1. Signed-out load: no 401 retry storm, OAuth providers discovered from `/api/auth/desktop/providers`
 *    (no hardcoded Google/GitHub flash).
 * 2. Sign-in via email/password, bearer auth, hash-history navigation (`#/chat/chief-of-staff` ->
 *    `#/desk` -> `#/chat/chief-of-staff`) preserving the Composer draft.
 * 3. TipTap Composer markdown (inline backticks, fenced code blocks, `Shift+Enter`) and
 *    drag-and-drop file attachment (outside `<main>` does not navigate; inside `<main>` attaches once).
 * 4. `NOTHING_TO_REPORT` not displayed in thread and `lastReplyPreview` rendered in sidebar.
 * 5. Chat states (#53): refusal, a lost connection, and Stop keep the draft and the scroll position.
 * 6. Alerts (#223): one alert on the Desk page for one Approval, and its click opens the card. The browser has no
 *    system notifications, so the page gets the alert and sends the click (`platform/memory.ts`).
 */

const desktopDir = fileURLToPath(new URL("..", import.meta.url));
const WEB_PORT = Number(process.env["DESKTOP_E2E_WEB_PORT"] ?? 3500);
const EMULATE_PORT = Number(process.env["DESKTOP_E2E_EMULATE_PORT"] ?? 4514);
const FAKE_PORT = Number(process.env["DESKTOP_E2E_FAKE_PORT"] ?? 4599);

const CANARY = `sk-desktop-e2e-${Date.now()}-DO-NOT-LEAK`;
const email = `desktop-linux-${Date.now()}@example.com`;
const password = "password-desktop-e2e-1234";

let servers: Servers;
let desktopGroup: ReturnType<typeof processGroup> | null = null;
let desktopUrl = "";
let browser: Browser;

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createNetServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close(() => reject(new Error("Could not allocate free port")));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForUrl(url: string, timeoutMs: number): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      const res = await fetch(url, { headers: { connection: "close" } });
      if (res.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function until<T>(fn: () => Promise<T | undefined | false>): Promise<T> {
  for (let i = 0; i < 100; i++) {
    const value = await fn();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Timed out");
}

async function createAuthedApiClient(webUrl: string, callEmail?: string) {
  let token: string | null = null;
  const api = createApiClient({
    baseUrl: webUrl,
    auth: {
      kind: "bearer",
      getToken: () => token,
      onToken: (next) => {
        token = next;
      },
    },
    fetch: async (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", desktopUrl);
      try {
        return await fetch(input, { ...init, headers });
      } catch (error) {
        // The connection was lost one time (`other side closed`), and the cause is not known. Show what the server did.
        const url = input instanceof Request ? input.url : String(input);
        const logs = servers.logs().split("\n").slice(-40).join("\n");
        throw new Error(`${init?.method ?? "GET"} ${url} did not get an answer. Last server logs:\n${logs}`, {
          cause: error,
        });
      }
    },
  });
  if (callEmail) await prepareLiveCall(api, callEmail, password, CANARY);
  else await api.signInEmail({ email, password });
  return api;
}

beforeAll(async () => {
  const desktopPort = await findFreePort();
  desktopUrl = `http://localhost:${desktopPort}`;

  servers = await startServers({
    webPort: WEB_PORT,
    emulatePort: EMULATE_PORT,
    fakePort: FAKE_PORT,
    env: {
      TRUSTED_ORIGINS: desktopUrl,
    },
  });

  desktopGroup = processGroup(desktopDir);
  desktopGroup.run("bunx", ["vp", "dev", "--bypass-lock", "--port", String(desktopPort)], {
    VITE_DUCKBOT_API_URL: servers.webUrl,
    DUCKBOT_VITE_CACHE_DIR: `node_modules/.vite-e2e-${desktopPort}`,
  });
  await waitForUrl(desktopUrl, 60_000);

  browser = openBrowser(`desktop-linux-${process.pid}`);
});

afterAll(() => {
  browser?.close();
  desktopGroup?.stop();
  servers?.stop();
});

describe("Linux Desktop SPA E2E", () => {
  it("loads signed out without a 401 retry storm or hardcoded OAuth provider flash", async () => {
    browser.open(`${desktopUrl}/#/sign-in`);
    browser.waitText("Sign in to Duck Bot", 60_000);

    // Backend discovery endpoint returns [] when no OAuth secrets are configured.
    const providersRes = await fetch(`${servers.webUrl}/api/auth/desktop/providers`);
    expect(providersRes.ok).toBe(true);
    expect(await providersRes.json()).toEqual([]);

    // Bearer-auth Desktop skips /api/me when no token is stored (0 requests) or fetches at most once without retrying.
    const resources = browser.js<string[]>(`performance.getEntriesByType("resource").map((e) => e.name)`);
    const meRequests = resources.filter((url) => url.endsWith("/api/me"));
    expect(meRequests.length).toBeLessThanOrEqual(2);

    // Without Google/GitHub secrets configured, neither button flashes or renders.
    const buttonLabels = browser.js<string[]>(
      `[...document.querySelectorAll("button")].filter(__visible).map((b) => __name(b))`,
    );
    expect(buttonLabels).not.toContain("Google");
    expect(buttonLabels).not.toContain("GitHub");
  });

  it("signs in with bearer auth and preserves Composer draft across hash-history navigation", async () => {
    browser.clickButton("Sign up");
    browser.waitText("Create your Duck Bot account");
    browser.fill("input[name=name]", "Linux Desktop Tester");
    browser.fill("input[type=email]", email);
    browser.fill("input[type=password]", password);
    browser.clickButton("Create account");

    browser.waitFor(`location.hash.startsWith("#/chat/chief-of-staff")`, 30_000);
    browser.waitText("Which model key do you have?");

    browser.js(
      `[...document.querySelectorAll('[role=radio]')].find((r) => r.getAttribute("aria-label") === "OpenAI")?.click() ?? true`,
    );
    browser.clickButton("Continue");
    browser.waitText("Add your OpenAI key");
    browser.fill('input[placeholder="Paste key"]', CANARY);
    browser.clickButton("Save");
    browser.waitText("Model key saved");
    browser.waitText("Thanks, I'm ready. What should we start with?");

    // Configure Echo Model via bearer-authenticated API client.
    const api = await createAuthedApiClient(servers.webUrl);
    await api.setModelSlots({
      main: { model: { vendor: "openai", model: "duckbot-echo" }, effort: "medium" },
      background: null,
      backup: null,
    });

    browser.clickButton("Just chat");
    browser.waitFor(`!document.body.innerText.includes("Thanks, I'm ready.")`);

    // Type a draft without sending, navigate via hash history, and confirm draft survives.
    const draft = "Draft surviving hash navigation";
    browser.typeInComposer(draft);
    browser.waitFor(
      `document.querySelector('[contenteditable="true"]')?.textContent?.includes(${JSON.stringify(draft)})`,
    );

    browser.js(`(location.hash = "#/desk", true)`);
    browser.waitFor(`location.hash.startsWith("#/desk")`, 15_000);
    browser.waitFor(`!!document.querySelector('button[aria-label="Filter Desk"]')`);

    browser.js(`(location.hash = "#/chat/chief-of-staff", true)`);
    browser.waitFor(`location.hash.startsWith("#/chat/chief-of-staff")`, 15_000);
    browser.waitFor(
      `document.querySelector('[contenteditable="true"]')?.textContent?.includes(${JSON.stringify(draft)})`,
    );
  });

  it("connects Resend with the Desktop session and copies the Bot address", async () => {
    const api = await createAuthedApiClient(servers.webUrl);
    const capture = (name: string) => {
      const dir = process.env["EMAIL_SHOTS"];
      if (!dir) return;
      for (const theme of ["light", "dark"]) {
        browser.js(`document.documentElement.classList.toggle("dark",${theme === "dark"})`);
        browser.js("new Promise(resolve=>setTimeout(()=>resolve(true),350))");
        browser.screenshot(dir + "/desktop-" + name + "-" + theme + ".png");
      }
      browser.js('document.documentElement.classList.remove("dark")');
    };
    const visit = () => browser.js('(location.hash="#/chat/chief-of-staff?settings=email",true)');
    if (process.env["EMAIL_SHOTS"]) emailLoading(browser, visit, capture);
    else visit();
    browser.waitText("Cloudflare Email");
    capture("choose");
    browser.clickButton("Connect Resend");
    browser.fill("#email-domain", "mail.example.com");
    browser.clickButton("Continue");
    browser.waitText("Full access key");
    capture("key");
    browser.fill("#resend-key", "re_sending");
    browser.clickButton("Continue");
    browser.waitText("This key can only send.");
    capture("wrong");
    browser.fill("#resend-key", "re_pending");
    browser.clickButton("Continue");
    browser.waitText("resend._domainkey.mail");
    capture("records");
    browser.clickButton("Check again");
    browser.waitText("chief-of-staff@mail.example.com");
    capture("verified");
    expect((await api.getEmailSettings()).addresses[0]?.address).toBe("chief-of-staff@mail.example.com");
    browser.clickButton("Copy chief-of-staff@mail.example.com");
    browser.clickButton("Disconnect");
    browser.waitText("Disconnect Resend?");
    browser.js(
      `([...document.querySelectorAll('[role=alertdialog] button')].find((x) => x.textContent === "Disconnect").click(), true)`,
    );
    browser.waitText("Resend is disconnected");
    capture("disconnected");
    browser.clickButton("Connect Resend");
    browser.fill("#email-domain", "mail.example.com");
    browser.clickButton("Continue");
    browser.fill("#resend-key", "re_failed");
    browser.clickButton("Continue");
    browser.waitText("Verification failed.");
    capture("failed");
    browser.js('(location.hash="#/chat/chief-of-staff",true)');
    browser.waitFor("!!document.querySelector('[contenteditable=\"true\"]')");
  });

  it("supports TipTap markdown + Shift+Enter and safe drag-and-drop file attachment", () => {
    // Clear existing draft in the TipTap editor.
    browser.js(
      `(() => { const ed = document.querySelector('[contenteditable="true"]'); ed.focus(); document.execCommand("selectAll"); document.execCommand("delete"); return true; })()`,
    );

    // Test inline backtick, Shift+Enter newline (must not send), and fenced code block.
    browser.typeInComposer("Run `echo hi`");
    browser.press("Shift+Enter");
    browser.typeInComposer("```ts");
    browser.press("Shift+Enter");
    browser.typeInComposer("const x = 1;");
    browser.press("Shift+Enter");
    browser.typeInComposer("```");

    // Still in Composer (Shift+Enter did not send); inline code or code block rendered in editor.
    const editorHtml = browser.js<string>(`document.querySelector('[contenteditable="true"]')?.innerHTML ?? ""`);
    expect(editorHtml).toContain("echo hi");
    expect(editorHtml).toContain("const x = 1;");

    // Send with Enter and wait for Echo reply.
    browser.press("Enter");
    browser.waitText("Echo:", 30_000);
    browser.waitText("echo hi", 30_000);

    // Drag-and-drop outside <main> (on sidebar): must call preventDefault() and must not navigate or attach.
    const urlBeforeOutsideDrop = browser.url();
    const outsideResult = browser.js<{ dragoverPrevented: boolean; dropPrevented: boolean }>(`(() => {
      const sidebar = document.querySelector('[data-slot="app-sidebar"]') || document.body;
      const dt = new DataTransfer();
      dt.items.add(new File(["outside"], "outside.txt", { type: "text/plain" }));
      const dragover = new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt });
      sidebar.dispatchEvent(dragover);
      const drop = new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt });
      sidebar.dispatchEvent(drop);
      return { dragoverPrevented: dragover.defaultPrevented, dropPrevented: drop.defaultPrevented };
    })()`);
    expect(outsideResult.dragoverPrevented).toBe(true);
    expect(outsideResult.dropPrevented).toBe(true);
    expect(browser.url()).toBe(urlBeforeOutsideDrop);
    expect(browser.js<boolean>(`document.body.innerText.includes("outside.txt")`)).toBe(false);

    // Drag-and-drop inside <main>: must attach the file cleanly once.
    browser.js(`(() => {
      const main = document.querySelector("main");
      const dt = new DataTransfer();
      dt.items.add(new File(["hello linux desktop"], "notes.txt", { type: "text/plain" }));
      main.dispatchEvent(new DragEvent("dragenter", { bubbles: true, cancelable: true, dataTransfer: dt }));
      main.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
      main.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
      return true;
    })()`);
    browser.waitText("notes.txt", 15_000);
    const notesCount = browser.js<number>(`document.body.innerText.split("notes.txt").length - 1`);
    expect(notesCount).toBe(1);
  });

  it("hides NOTHING_TO_REPORT in thread and renders lastReplyPreview in the sidebar", async () => {
    const api = await createAuthedApiClient(servers.webUrl);
    const bots = await api.listBots();
    const cos = bots.find((b) => b.slug === "chief-of-staff");
    expect(cos?.lastReplyPreview).toBeTruthy();
    expect(cos?.lastReplyPreview).not.toContain("NOTHING_TO_REPORT");

    // Create a specialist Bot via the Desktop UI (?new=bot) and verify its live lastReplyPreview in the sidebar.
    browser.js(`(location.hash = "#/chat/chief-of-staff?new=bot", true)`);
    browser.waitText("New Bot", 15_000);
    browser.fill('input[placeholder*="Research"], input[name="name"], [role="dialog"] input', "Linux Spec");
    browser.clickButton("Create");
    browser.waitFor(`location.hash.startsWith("#/chat/linux-spec")`, 15_000);
    browser.typeInComposer("Hello specialist");
    browser.press("Enter");
    browser.waitText("Echo: Hello specialist", 30_000);

    // Sidebar displays the specialist bot's lastReplyPreview (live-invalidated via queryKeys.bots).
    browser.waitFor(
      `(document.querySelector('[data-slot="app-sidebar"]')?.innerText ?? "").includes("Echo: Hello specialist")`,
      15_000,
    );

    // Thread never displays NOTHING_TO_REPORT.
    expect(browser.js<boolean>(`document.body.innerText.includes("NOTHING_TO_REPORT")`)).toBe(false);
  });

  it("keeps the draft and the scroll position in each chat state", { timeout: 240_000 }, async () => {
    const go = (bot: string) => {
      browser.js(`(location.hash = "#/chat/${bot}", true)`);
      browser.waitFor(
        `location.hash.startsWith("#/chat/${bot}") && !!document.querySelector('[contenteditable="true"]')`,
        30_000,
      );
    };
    const api = await createAuthedApiClient(servers.webUrl);
    const t = { browser, api, bot: "chief-of-staff", other: "linux-spec", go };
    startsAboveTheComposer(t);
    await keepsDraftOnStyleRollback(t);
    await keepsDraftAfterRefusal(t);
    await sendsOnceAfterReconnect(t);
    await keepsPlaceAfterStop(t);
  });

  it("alerts one time on the Desk page, and a click opens that card", { timeout: 420_000 }, async () => {
    const api = await createAuthedApiClient(servers.webUrl);
    const bot = "chief-of-staff";
    browser.js(`(location.hash = "#/chat/${bot}", true)`);
    browser.waitFor(`!!document.querySelector('[contenteditable="true"]')`, 30_000);
    await until(async () => (await api.listTurns(bot)).every((t) => t.status !== "working"));
    browser.typeInComposer(
      `/tool create_routine {"title":"Reply to Dana","prompt":"/send dana@example.com Hello","schedule":"0 9 * * *"}`,
    );
    browser.press("Enter");
    const create = await until(async () =>
      (await api.listApprovals(bot, "pending")).find((a) => a.toolName === "create_routine"),
    );
    await api.resolveApproval(bot, create.id, { approved: true });
    const routine = await until(async () =>
      (await api.listRoutines()).routines.find((r) => r.title === "Reply to Dana"),
    );
    await until(async () => (await api.listTurns(bot)).every((t) => t.status !== "working"));

    browser.js(
      `(window.alerts = [], window.addEventListener("duckbot:notify", (e) => window.alerts.push(e.detail)), location.hash = "#/desk", true)`,
    );
    browser.waitFor(`!!document.querySelector('button[aria-label="Filter Desk"]')`, 15_000);
    await api.runRoutineNow(bot, routine.id);
    const item = await until(async () =>
      (await api.listDesk()).needsYou.find((d) => d.type === "approval" && d.title.includes("dana@example.com")),
    );
    const alerts = `window.alerts.filter((a) => a.deskItemId === ${JSON.stringify(item.id)}).length`;
    browser.waitFor(`${alerts} === 1`, 45_000);

    browser.js(
      `(window.dispatchEvent(new CustomEvent("duckbot:notification-action", { detail: ${JSON.stringify({ deskItemId: item.id, bot: "", action: "open" })} })), true)`,
    );
    browser.waitFor(
      `location.hash === ${JSON.stringify(`#/desk?item=${item.id}`)} && !!document.querySelector('[data-slot="page-content"] .ring-2')?.innerText.includes("dana@example.com")`,
      15_000,
    );
    // The page also loads Desk each 10 seconds. The alert does not come again.
    await new Promise((done) => setTimeout(done, 12_000));
    expect(browser.js<number>(alerts)).toBe(1);
    expect((await api.listApprovals(bot)).find((a) => a.id === item.refId)?.status).toBe("pending");

    // Another device turns this Desktop off (#232). The alert of that time does not come later.
    const turnDesktop = async (on: boolean) => {
      const desktops = (await api.listNotificationDevices()).filter((d) => d.app === "desktop");
      expect(desktops.length).toBeGreaterThan(0);
      for (const { id } of desktops) await api.switchNotificationDevice(id, on);
    };
    const known = new Set((await api.listDesk()).needsYou.map((d) => d.id));
    const next = async () => {
      await api.runRoutineNow(bot, routine.id);
      const added = await until(async () => (await api.listDesk()).needsYou.find((d) => !known.has(d.id)));
      known.add(added.id);
      return `window.alerts.filter((a) => a.deskItemId === ${JSON.stringify(added.id)}).length`;
    };
    await turnDesktop(false);
    const whileOff = await next();
    // Two checks of Desk.
    await new Promise((done) => setTimeout(done, 65_000));
    expect(browser.js<number>(whileOff)).toBe(0);
    await turnDesktop(true);
    browser.waitFor(`${await next()} === 1`, 45_000);
    expect(browser.js<number>(whileOff)).toBe(0);

    // Another device sends a test in the quiet hours (#237). This Desktop has no push address.
    const clock = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString().slice(11, 16);
    await api.updateMe({ timezone: "UTC" });
    await api.updateNotificationSettings({ quietHours: { start: clock(-2), end: clock(2), enabled: true } });
    const inQuiet = await next();
    expect((await api.sendTestNotification()).sent).toBeGreaterThan(0);
    const tests = `window.alerts.filter((a) => a.body.startsWith("This is a test.")).length`;
    browser.waitFor(`${tests} === 1`, 45_000);
    // One more check of Desk.
    await new Promise((done) => setTimeout(done, 32_000));
    expect(browser.js<number>(tests)).toBe(1);
    expect(browser.js<number>(inQuiet)).toBe(0);
    await api.updateNotificationSettings({ quietHours: { enabled: false } });
  });
  it("starts a Live Call and saves its words", async () => {
    const callEmail = "call-" + email;
    const api = await createAuthedApiClient(servers.webUrl, callEmail);
    // A hash change keeps the previous Desktop session. Start a fresh page for this User.
    browser.open("about:blank");
    await liveCall(browser, api, desktopUrl + "/#/chat/chief-of-staff", "desktop", () => {
      browser.open(desktopUrl + "/#/sign-in");
      browser.waitText("Sign in to Duck Bot", 60000);
      browser.fill("input[type=email]", callEmail);
      browser.fill("input[type=password]", password);
      browser.clickButton("Sign in");
      browser.waitFor('location.hash.startsWith("#/chat/")', 60000);
    });
  }, 420000);
});
