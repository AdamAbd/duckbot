import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { createApiClient, type ApiClient } from "@duckbot/data";
import WebSocket from "ws";
import { expect } from "vite-plus/test";
import { openBrowser, type Browser } from "../f1-browser";
import type { Servers } from "../servers";
import { GROUPS, SIZES, THEMES, filesOf, widthsOf, type GroupId, type ScreenOf, type Theme } from "./groups";
import { OUT } from "./output";
import { SAMPLE } from "./sample";

export const COS = "chief-of-staff";
export const PASSWORD = "password-e2e-1234";

export interface Shot {
  path: string;
  /** A JS expression that is true when the screen shows its data. */
  ready: string;
  /** Steps after each page load, for a state that has no address. */
  prepare?: () => void | Promise<void>;
  /** Keep the clock times: they are part of the sample data (Routines, quiet hours). */
  keepClock?: boolean;
  /** Open the sidebar over the page in the narrow window. */
  sidebar?: "open";
  /** A page of the Worker without scripts. Its theme comes from the cookie of the application. */
  withoutScripts?: boolean;
}

export const hasText = (text: string) => `document.body.innerText.includes(${JSON.stringify(text)})`;

export async function until<T>(
  fn: () => Promise<T | undefined | null | false>,
  timeoutMs = 45_000,
  label = "the sample data",
): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

/** Fonts and images loaded, no loading state, and no DOM change for 400 ms (at most 8 s). */
const SETTLED = `(async () => {
  await document.fonts.ready;
  const end = Date.now() + 8000;
  let last = "";
  let since = Date.now();
  while (Date.now() < end) {
    const html = document.body.innerHTML;
    const loading = document.querySelector('[data-slot="skeleton"]') || [...document.images].some((i) => !i.complete);
    if (loading || html.length !== last.length) { last = html; since = Date.now(); }
    else if (Date.now() - since > 400) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return true;
})()`;

/** The chat at its last message, and the `#` part of the path in view. The page can grow after it scrolls. */
const SCROLLED = `(() => {
  const chat = document.querySelector('[data-slot="message-scroller-viewport"]');
  if (chat) chat.scrollTop = chat.scrollHeight;
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "start" });
  return true;
})()`;

/** Same picture on each run: no motion, no text cursor, and fixed times, durations and random IDs. */
const freeze = (keepClock: boolean) => `(() => {
  if (!document.getElementById("screens-freeze")) {
    const style = document.createElement("style");
    style.id = "screens-freeze";
    style.textContent = "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}";
    document.head.append(style);
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    let text = node.nodeValue;
    text = text.replace(/\\bNow \\d{2}:\\d{2}\\b/, "Now 09:41");
    if (!${keepClock}) text = text.replace(/\\b\\d{1,2}:\\d{2}\\b/g, "09:41");
    text = text.replace(/\\b(?:\\d+m )?\\d+s\\b/g, "3s").replace(/\\b([a-z]{2,6})_[0-9a-zA-Z-]{16,}/g, "$1_sample");
    text = text.replace(/\\bduckbot-[a-z0-9]{10,}/g, "duckbot-sample");
    text = text.replace(/\\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\\b/g, "00000000-0000-4000-8000-000000000000");
    if (text !== node.nodeValue) node.nodeValue = text;
  }
  return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))));
})()`;

let studioSeq = 0;

/** One User on one set of servers: sample data through the API, pictures through the browser. */
export class Studio {
  private _browser?: Browser;
  private readonly browserSession: string;
  readonly api: ApiClient;
  private token: string | null = null;
  private readonly sockets = new Map<string, WebSocket>();

  constructor(
    readonly servers: Servers,
    private readonly groups: readonly GroupId[],
  ) {
    this.browserSession = `screens-${process.pid}-${++studioSeq}-${groups[0] ?? "web"}`;
    this.api = createApiClient({
      baseUrl: servers.webUrl,
      auth: { kind: "bearer", getToken: () => this.token, onToken: (t) => void (this.token = t) },
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("origin", servers.webUrl);
        return fetch(input, { ...init, headers });
      },
    });
    // Old pictures of these groups must not hide a missing one.
    for (const id of groups) rmSync(join(OUT, id), { recursive: true, force: true });
  }

  get browser(): Browser {
    return (this._browser ??= openBrowser(this.browserSession));
  }

  async signUp(): Promise<void> {
    await this.api.signUpEmail({ name: SAMPLE.user, email: SAMPLE.email, password: PASSWORD });
    await this.api.updateMe({ timezone: SAMPLE.timezone });
  }

  /** The Echo Model answers, and the three sample Bots exist. */
  async seedBots(): Promise<void> {
    const model = { vendor: "openai", model: "duckbot-echo" } as const;
    await this.api.setModelSlots({
      main: { model, effort: "medium" },
      background: { model, effort: "low" },
      backup: null,
    });
    // Onboarding ends only after a Model key exists. The Echo Model never uses it.
    await this.api.saveSecret({
      name: "OPENAI_API_KEY",
      kind: "model-key",
      vendor: "openai",
      binding: { host: "api.openai.com", header: "authorization", scheme: "Bearer " },
      value: "sample-openai-key-0001",
    });
    await this.api.applyOnboarding({ action: "skip" });
    await this.api.createBot({ name: SAMPLE.bots[1], character: "research-bot", description: "Finds sources." });
    await this.api.createBot({ name: SAMPLE.bots[2], character: "code-bot", description: "Writes and reviews code." });
    for (const bot of [COS, "research-bot", "code-bot"]) {
      await this.api.updatePolicy(bot, { preset: "ask-for-changes" });
    }
  }

  signIn(): void {
    const b = this.browser;
    b.open(`${this.servers.webUrl}/sign-in`);
    b.waitText("Sign in to Duck Bot", 90_000);
    b.fill("input[type=email]", SAMPLE.email);
    b.fill("input[type=password]", PASSWORD);
    b.clickButton("Sign in");
    b.waitFor(`location.pathname.startsWith("/chat/")`, 60_000);
  }

  /** Send a chat message as the User. Returns the Run ID. */
  async send(bot: string, text: string, forwardedProps: object = {}): Promise<string> {
    let socket = this.sockets.get(bot);
    if (!socket) {
      const { ticket } = await this.api.wsTicket(bot);
      const opened = new WebSocket(this.api.chatSocketUrl(bot, ticket));
      await new Promise<void>((resolve, reject) => {
        opened.on("open", () => resolve());
        opened.on("error", reject);
      });
      this.sockets.set(bot, (socket = opened));
    }
    const runId = `run_${crypto.randomUUID()}`;
    const message = { id: `msg_${runId}`, role: "user", content: text, parts: [{ type: "text", content: text }] };
    socket.send(
      JSON.stringify({
        threadId: "main",
        runId,
        messages: [message],
        tools: [],
        context: [],
        state: {},
        forwardedProps,
      }),
    );
    return runId;
  }

  /** Send a chat message and wait until the Bot finishes. */
  async ask(bot: string, text: string, forwardedProps: object = {}): Promise<void> {
    const runId = await this.send(bot, text, forwardedProps);
    await until(async () =>
      (await this.api.listTurns(bot)).some(
        (t) => t.runId === runId && ["done", "failed", "stopped"].includes(t.status),
      ),
    );
  }

  /**
   * Wait for a JS expression in the page. `Browser.waitFor` blocks this process, and the fake
   * services answer from this process. So a page that needs a fake must use this wait.
   */
  async see(expression: string): Promise<void> {
    try {
      await until(async () => this.browser.js<boolean>(`!!(${expression})`), 60_000, expression);
    } catch (error) {
      const text = this.browser.js<string>("document.body.innerText.slice(-1500)");
      throw new Error(`${(error as Error).message}\nPage text tail:\n${text}`, { cause: error });
    }
  }

  /** Save one screen at each width, in light and dark. */
  async shoot<G extends GroupId>(group: G, screen: ScreenOf<G>, shot: Shot): Promise<void> {
    const b = this.browser;
    for (const width of widthsOf(group, screen)) {
      b.viewport(width, SIZES[width]);
      b.colorScheme("light");
      b.js(`(() => { try { localStorage.clear(); } catch {} return true; })()`);
      // A path with only a new `#` part does not load the page again, so leave the page first.
      b.open("about:blank");
      b.open(shot.path.startsWith("http") ? shot.path : `${this.servers.webUrl}${shot.path}`);
      await this.see(shot.ready);
      if (shot.sidebar === "open") b.clickButton("Show sidebar");
      if (shot.prepare) {
        // A click or a key during the first load can get lost.
        this.browser.js(SETTLED);
        await shot.prepare();
      }
      for (const theme of THEMES) this.save(group, screen, width, theme, shot);
    }
  }

  private save(group: GroupId, screen: string, width: number, theme: Theme, shot: Shot): void {
    const b = this.browser;
    b.colorScheme(theme);
    if (shot.withoutScripts) {
      b.js(`(document.cookie = "duckbot-theme=${theme}; path=/", true)`);
      b.open(`${this.servers.webUrl}${shot.path}`);
      b.waitFor(shot.ready);
    }
    b.waitFor(`document.documentElement.classList.contains("dark") === ${theme === "dark"}`);
    b.js(SETTLED);
    b.js(freeze(shot.keepClock ?? false));
    b.js(SCROLLED);
    const file = join(OUT, group, `${screen}.${width}.${theme}.png`);
    mkdirSync(dirname(file), { recursive: true });
    b.screenshot(file);
  }

  /** Each screen of these groups has all its pictures. */
  expectComplete(): void {
    const expected = GROUPS.filter((g) => this.groups.includes(g.id)).flatMap((g) => filesOf(g));
    expect(expected.filter((file) => !existsSync(join(OUT, file)))).toEqual([]);
  }

  close(): void {
    for (const socket of this.sockets.values()) socket.close();
    this._browser?.close();
    this.servers.stop();
  }
}
