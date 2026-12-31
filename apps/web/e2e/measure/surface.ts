import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import WebSocket from "ws";
import type { WINDOW } from "./data";

/**
 * One page that the measurement controls. Every call is asynchronous, because the proxy of the
 * failed-connection task runs in this process (`openBrowser` blocks the process).
 */
export interface SurfaceDriver {
  /** Go to an application path, for example `/routines`. */
  go(path: string): Promise<void>;
  /** End the session, then show the sign-in page. */
  signOut(): Promise<void>;
  /** Run a JS expression in the page. Promises are awaited, for `timeoutMs` at most (default 5 seconds). */
  js<T>(expression: string, timeoutMs?: number): Promise<T>;
  /** Put the text cursor in an element, then type. */
  type(selector: string, text: string): Promise<void>;
  enter(): Promise<void>;
  key(key: "Tab" | "Escape"): Promise<void>;
  screenshot(): Promise<string>;
  resize?(size: typeof WINDOW): Promise<void>;
  /** Select a browser contrast preference. */
  emulateContrast?(mode: "forced" | "more" | "default"): Promise<void>;
  /** Ask the browser for the names it exposes to assistive technology. */
  controls(): Promise<{ count: number; unnamed: string[] }>;
  browser: string;
  close(): Promise<void>;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const focus = (selector: string) =>
  `(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.focus(); return document.activeElement === e; })()`;

let chromeSeq = 0;

/** Chrome through the DevTools protocol. `agent-browser` finds and starts the browser. */
export async function openChrome(origin: string, size: typeof WINDOW, initScript?: string): Promise<SurfaceDriver> {
  const session = `measure-${process.pid}-${++chromeSeq}`;
  const agent = (...args: string[]) =>
    execFileSync("agent-browser", ["--session", session, ...args], { encoding: "utf8", timeout: 60_000 }).trim();
  agent("open", "about:blank");
  const socket = new WebSocket(agent("get", "cdp-url"));
  await new Promise<void>((resolve, reject) => {
    socket.on("open", () => resolve());
    socket.on("error", reject);
  });
  let next = 0;
  const waiting = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void }>();
  socket.on("message", (data: Buffer) => {
    const message = JSON.parse(data.toString()) as { id?: number; result?: never; error?: { message: string } };
    const call = message.id === undefined ? undefined : waiting.get(message.id);
    if (!call) return;
    waiting.delete(message.id!);
    if (message.error) call.reject(new Error(message.error.message));
    else call.resolve(message.result!);
  });
  let sessionId: string | undefined;
  const send = <T>(method: string, params: object = {}) =>
    new Promise<T>((resolve, reject) => {
      const id = ++next;
      waiting.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });

  const { product } = await send<{ product: string }>("Browser.getVersion");
  const { targetInfos } = await send<{ targetInfos: { targetId: string; url: string }[] }>("Target.getTargets");
  // Chrome also lists its own pages (`chrome://…`) here.
  const target = targetInfos.find((t) => t.url === "about:blank")!;
  const attached = await send<{ sessionId: string }>("Target.attachToTarget", {
    targetId: target.targetId,
    flatten: true,
  });
  sessionId = attached.sessionId;
  if (initScript) {
    await send("Page.enable");
    await send("Page.addScriptToEvaluateOnNewDocument", { source: initScript });
  }
  await send("Emulation.setDeviceMetricsOverride", { ...size, deviceScaleFactor: 1, mobile: false });

  // Chrome ends the call itself when the page loads again.
  const js = async <T>(expression: string): Promise<T> => {
    const out = await send<{ result: { value: T }; exceptionDetails?: { text: string; exception?: object } }>(
      "Runtime.evaluate",
      { expression, awaitPromise: true, returnByValue: true, userGesture: true },
    );
    if (out.exceptionDetails) throw new Error(JSON.stringify(out.exceptionDetails).slice(0, 500));
    return out.result.value;
  };
  const go = async (path: string) => {
    await send("Page.navigate", { url: `${origin}${path}` });
  };
  return {
    browser: `${product} (headless)`,
    js,
    go,
    async resize(size) {
      await send("Emulation.setDeviceMetricsOverride", { ...size, deviceScaleFactor: 1, mobile: false });
    },
    async emulateContrast(mode) {
      await send("Emulation.setEmulatedMedia", {
        features:
          mode === "default"
            ? []
            : [
                mode === "forced"
                  ? { name: "forced-colors", value: "active" }
                  : { name: "prefers-contrast", value: "more" },
              ],
      });
    },
    async signOut() {
      await send("Network.clearBrowserCookies");
      await go("/sign-in");
    },
    async type(selector, text) {
      await js(focus(selector));
      await send("Input.insertText", { text });
    },
    async enter() {
      const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
      await send("Input.dispatchKeyEvent", { type: "keyDown", ...key, text: "\r" });
      await send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
    },
    async key(name) {
      const key = { key: name, code: name, windowsVirtualKeyCode: name === "Tab" ? 9 : 27 };
      await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...key });
      await send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
    },
    async screenshot() {
      return (await send<{ data: string }>("Page.captureScreenshot")).data;
    },
    async controls() {
      type Node = { ignored: boolean; role?: { value: string }; name?: { value: string } };
      const { nodes } = await send<{ nodes: Node[] }>("Accessibility.getFullAXTree");
      const controls = new Set([
        "button",
        "checkbox",
        "combobox",
        "link",
        "radio",
        "slider",
        "switch",
        "tab",
        "textbox",
        "searchbox",
        "spinbutton",
      ]);
      const interactive = nodes.filter((node) => !node.ignored && controls.has(node.role?.value ?? ""));
      return {
        count: interactive.length,
        unnamed: interactive.filter((node) => !node.name?.value.trim()).map((node) => node.role!.value),
      };
    },
    async close() {
      socket.close();
      agent("close");
    },
  };
}

/**
 * The real Desktop window on Linux: the Tauri application with its WebKitGTK WebView, through
 * `WebKitWebDriver`. The process needs a display and a Secret Service (docs/testing.md).
 */
export async function openDesktopWindow(
  application: string,
  apiUrl: string,
  size: typeof WINDOW,
  profile?: string,
): Promise<SurfaceDriver> {
  const port = 4790;
  // A private XDG profile alone still uses the login session's Secret Service.
  const args = [`--port=${port}`];
  if (profile) {
    args.unshift(
      "--",
      "sh",
      "-ec",
      'printf "\n" | gnome-keyring-daemon --unlock --components=secrets; exec WebKitWebDriver "$@"',
      "desktop-test",
    );
  }
  const driver: ChildProcess = spawn(profile ? "dbus-run-session" : "WebKitWebDriver", args, {
    // Without this output, a crash of the application only shows as a lost session.
    stdio: ["ignore", "ignore", "inherit"],
    // Desktop can restart after a server change. Give this test a private process group and profile.
    detached: !!profile,
    env: {
      ...process.env,
      ...(profile
        ? {
            HOME: profile,
            XDG_CONFIG_HOME: profile,
            XDG_DATA_HOME: profile,
            XDG_CACHE_HOME: profile,
            XDG_RUNTIME_DIR: profile,
            GNOME_KEYRING_CONTROL: undefined,
            DBUS_SESSION_BUS_ADDRESS: undefined,
          }
        : {}),
      DUCKBOT_API_URL: apiUrl,
      TAURI_AUTOMATION: "true",
      TAURI_WEBVIEW_AUTOMATION: "true",
    },
  });
  const stopDriver = () => {
    if (profile && driver.pid) {
      try {
        process.kill(-driver.pid);
      } catch {
        // WebKit already closed the process group.
      }
    } else driver.kill();
  };
  const server = `http://127.0.0.1:${port}`;
  let base = server;
  const call = async <T>(method: "GET" | "POST" | "DELETE", path: string, body?: object): Promise<T> => {
    const response = await fetch(`${base}${path}`, {
      method,
      ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
    const { value } = (await response.json()) as { value: T & { error?: string; message?: string } };
    if (!response.ok) throw new Error(`${value.error}: ${value.message}`.slice(0, 500));
    return value;
  };
  for (let i = 0; ; i++) {
    try {
      await call("GET", "/status");
      break;
    } catch (error) {
      if (i > 50 || driver.exitCode !== null) {
        stopDriver();
        throw error;
      }
      await pause(200);
    }
  }
  let limit = 0;
  let pid = 0;
  /** Start the application. Returns the version of wry, the WebView library of Tauri. */
  const launch = async (): Promise<string> => {
    base = server;
    limit = 0;
    const created = await call<{
      sessionId: string;
      capabilities: { browserVersion: string; "webkit:processID": number };
    }>("POST", "/session", {
      capabilities: { alwaysMatch: { "webkitgtk:browserOptions": { binary: application, args: [] } } },
    });
    base = `${server}/session/${created.sessionId}`;
    pid = created.capabilities["webkit:processID"];
    await call("POST", "/window/rect", { x: 0, y: 0, ...size });
    return created.capabilities.browserVersion;
  };
  /** A closed window keeps the application in the tray, and only one can run. So end the process. */
  const quit = async () => {
    await call("DELETE", "").catch(() => undefined);
    try {
      process.kill(pid);
    } catch {
      // already gone
    }
    await pause(1_000);
  };
  const wry = await launch().catch((error: unknown) => {
    stopDriver();
    throw error;
  });

  const js = async <T>(expression: string, timeoutMs = 5_000): Promise<T> => {
    // A page that loads again never answers. Then only this limit ends the call.
    if (timeoutMs !== limit) await call("POST", "/timeouts", { script: (limit = timeoutMs) });
    const out = await call<{ value?: T; error?: string }>("POST", "/execute/async", {
      script: `const done = arguments[arguments.length - 1];
        Promise.resolve().then(() => (${expression})).then((value) => done({ value }), (e) => done({ error: String(e) }));`,
      args: [],
    });
    if (out.error) throw new Error(out.error);
    return out.value as T;
  };
  const keys = async (text: string) => {
    const element = await call<Record<string, string>>("GET", "/element/active");
    await call("POST", `/element/${Object.values(element)[0]}/value`, { text });
  };
  // The build of the application needs `pkg-config` too.
  const webkit = execFileSync("pkg-config", ["--modversion", "webkit2gtk-4.1"], { encoding: "utf8" }).trim();
  return {
    browser: `WebKitGTK ${webkit}, wry ${wry} (Tauri window)`,
    js,
    async go(path) {
      await js(`(location.hash = ${JSON.stringify(`#${path}`)}, true)`);
    },
    async signOut() {
      // WebKitGTK 2.54.5 can crash when the page leaves a chat for the sign-in page. So start again.
      await js(`window.__TAURI_INTERNALS__.invoke("auth_clear_token").then(() => true)`);
      await quit();
      await launch();
      await js(`new Promise((resolve) => {
        const look = () => (document.body?.innerText.trim() ? resolve(true) : setTimeout(look, 50));
        look();
      })`);
      await js(`(location.hash = "#/sign-in", true)`);
    },
    async type(selector, text) {
      await js(focus(selector));
      await keys(text);
    },
    enter: () => keys("\uE007"),
    key: (name) => keys(name === "Tab" ? "\uE004" : "\uE00C"),
    screenshot: () => call<string>("GET", "/screenshot"),
    async resize(size) {
      await call("POST", "/window/rect", { x: 0, y: 0, ...size });
    },
    async controls() {
      const elements = await call<Record<string, string>[]>("POST", "/execute/sync", {
        script: `return [...document.querySelectorAll('button,input,a[href],select,textarea,[role=button],[role=checkbox],[role=radio],[role=switch],[role=tab],[role=textbox],[role=combobox],[role=slider]')]
          .filter(e=>e.getClientRects().length && !e.closest('[inert],[aria-hidden="true"]') && getComputedStyle(e).visibility==="visible")`,
        args: [],
      });
      const unnamed: string[] = [];
      for (const element of elements) {
        const path = `/element/${Object.values(element)[0]}`;
        const label = await call<string>("GET", path + "/computedlabel");
        if (!label.trim()) unnamed.push(await call<string>("GET", path + "/computedrole"));
      }
      return { count: elements.length, unnamed };
    },
    async close() {
      await quit().finally(stopDriver);
    },
  };
}
