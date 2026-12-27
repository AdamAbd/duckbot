import { execFileSync } from "node:child_process";

/**
 * Tiny headless-browser driver for the F1 E2E: `agent-browser` (Chrome over CDP) in its own
 * named session. Every step is a CLI call; page checks run as JS in the page.
 */
export interface Browser {
  open(url: string): void;
  /** Window size for this and later `open()` calls (default 1440×900). */
  viewport(width: number, height: number): void;
  /** Emulated `prefers-color-scheme`. */
  colorScheme(scheme: "light" | "dark"): void;
  /** Change the window size of the open page (`open` sets it back to 1440 × 900). */
  resize(width: number, height: number): void;
  /** Run JS in the page and return its (JSON) result. Promises are awaited. */
  js<T = unknown>(expression: string): T;
  /** Wait until a JS expression is truthy. */
  waitFor(expression: string, timeoutMs?: number): void;
  waitText(text: string, timeoutMs?: number): void;
  url(): string;
  /** Click the first visible button with this accessible name (aria-label or text). */
  clickButton(name: string, options?: { last?: boolean }): void;
  /** Real pointer click on a CSS selector (menus that open on pointer events). */
  click(selector: string): void;
  /** Move the pointer over the first match of a CSS selector. */
  hover(selector: string): void;
  /** Open the More menu beside the last message of this sender, and select an item. */
  messageAction(sender: "bot" | "user", name: string): void;
  /** Fill an input (CSS selector); `last` picks the last visible match. */
  fill(selector: string, value: string, options?: { last?: boolean }): void;
  /** Focus the Composer editor and type. */
  typeInComposer(text: string): void;
  press(key: string): void;
  /** Open a second tab of the same browser with this label, or go to an open tab (`t1` is the first). */
  newTab(label: string, url: string): void;
  switchTab(tab: string): void;
  screenshot(path: string): void;
  close(): void;
}

const HELPERS = `
  const __visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  const __name = (el) => (el.getAttribute("aria-label") || el.textContent || "").trim();
`;

export function openBrowser(session: string): Browser {
  const run = (args: string[], timeout = 60_000) =>
    execFileSync("agent-browser", ["--session", session, ...args], { encoding: "utf8", timeout });
  const js = <T>(expression: string): T => {
    const out = run(["--json", "eval", `(async () => { ${HELPERS} return (${expression}); })()`]);
    const parsed = JSON.parse(out) as { success: boolean; data?: { result: T }; error?: string };
    if (!parsed.success) throw new Error(`eval failed: ${parsed.error ?? out}`);
    return parsed.data!.result;
  };
  const waitFor = (expression: string, timeoutMs = 30_000) => {
    const until = Date.now() + timeoutMs;
    let last: unknown;
    while (Date.now() < until) {
      try {
        last = js(expression);
        if (last) return;
      } catch (error) {
        last = error;
      }
      execFileSync("sleep", ["0.3"]);
    }
    const text = js<string>("document.body.innerText.slice(-1500)");
    throw new Error(`Timed out waiting for: ${expression}\n(last: ${String(last)})\nPage text tail:\n${text}`);
  };
  let size = ["1440", "900"];
  return {
    viewport(width, height) {
      size = [String(width), String(height)];
      run(["set", "viewport", ...size]);
    },
    colorScheme: (scheme) => void run(["set", "media", scheme]),
    open(url) {
      run(["set", "viewport", ...size]);
      run(["open", url]);
    },
    resize: (width, height) => void run(["set", "viewport", String(width), String(height)]),
    js,
    waitFor,
    waitText: (text, timeoutMs) => waitFor(`document.body.innerText.includes(${JSON.stringify(text)})`, timeoutMs),
    url: () => js<string>("location.href"),
    clickButton(name, options = {}) {
      const pick = options.last ? "list[list.length - 1]" : "list[0]";
      waitFor(
        `(() => { const list = [...document.querySelectorAll("button")].filter((b) => __visible(b) && !b.disabled && __name(b) === ${JSON.stringify(name)}); const b = ${pick}; if (!b) return false; b.click(); return true; })()`,
      );
    },
    click(selector) {
      waitFor(`!!document.querySelector(${JSON.stringify(selector)})`);
      run(["click", selector]);
    },
    hover(selector) {
      waitFor(`!!document.querySelector(${JSON.stringify(selector)})`);
      run(["hover", selector]);
    },
    messageAction(sender, name) {
      const item = `[...document.querySelectorAll('[role="menuitem"]')].find((m) => __visible(m) && __name(m) === ${JSON.stringify(name)})`;
      // The list of actions changes when the Turn ends. Open the menu again until the item is there.
      waitFor(`(async () => {
        const wait = (ms) => new Promise((done) => setTimeout(done, ms));
        const message = [...document.querySelectorAll('[data-sender="${sender}"] [data-slot="message-actions"]')].at(-1);
        if (!message || document.querySelector('button[aria-label="Stop"]')) return false;
        if (!document.querySelector('[role="menu"][data-open]')) {
          message.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" }));
          await wait(100);
          message.querySelector('button[aria-label="More actions"]')?.click();
          await wait(200);
        }
        const item = ${item};
        if (item) { item.click(); return true; }
        document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        await wait(200);
        return false;
      })()`);
    },
    fill(selector, value, options = {}) {
      if (!options.last) {
        waitFor(`!!document.querySelector(${JSON.stringify(selector)})`);
        run(["fill", selector, value]);
        return;
      }
      // Mark the last visible match, then fill that one (agent-browser fills the first match).
      // Retry briefly if a concurrent React re-render replaces the element between marking and filling.
      const markExpr = `(() => { document.querySelectorAll("[data-e2e-fill]").forEach((e) => e.removeAttribute("data-e2e-fill")); const list = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(__visible); const el = list[list.length - 1]; if (!el) return false; el.setAttribute("data-e2e-fill", ""); return true; })()`;
      for (let attempt = 0; attempt < 3; attempt++) {
        waitFor(markExpr);
        try {
          run(["fill", "[data-e2e-fill]", value]);
          // A re-render can also drop the value directly after the fill.
          waitFor(
            `(() => { const list = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(__visible); return list[list.length - 1]?.value === ${JSON.stringify(value)}; })()`,
            2_000,
          );
          return;
        } catch (err) {
          if (attempt === 2) throw err;
        }
      }
    },
    typeInComposer(text) {
      waitFor(`!!document.querySelector('[contenteditable="true"]')`);
      run(["click", '[contenteditable="true"]']);
      run(["keyboard", "type", text]);
    },
    press: (key) => void run(["press", key]),
    newTab: (label, url) => void run(["tab", "new", "--label", label, url]),
    switchTab: (tab) => void run(["tab", tab]),
    screenshot: (path) => void run(["screenshot", path]),
    close: () => {
      try {
        run(["close"]);
      } catch {
        // already closed
      }
    },
  };
}
