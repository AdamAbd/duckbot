import { execFile, execFileSync } from "node:child_process";
import { MODEL_KEY_BINDINGS } from "@duckbot/domain";
import type { CallRecord } from "@emulators/ai";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { startF2Servers, type F2Servers } from "./f2-servers";

/**
 * Wave 3-F2 browser E2E: Settings Modal (lanes G, H) and Bot Panel (lane J) in a real headless
 * Chromium (`agent-browser` CLI), against `vp dev --mode e2e` with every external service faked
 * (`@duckbot/harness/testing`). No live paid API is called. Run: `vp run web#e2e -- e2e/f2.e2e.ts`.
 */

const BOT = "chief-of-staff";
const SESSION = `f2-e2e-${process.pid}`;
const FAKE_MCP_TOKEN = "mcp-e2e-token-0001";
let servers: F2Servers;

/** One `agent-browser` command in this test's own browser session. */
function ab(...args: string[]): string {
  return execFileSync("agent-browser", ["--session", SESSION, ...args], {
    encoding: "utf8",
    timeout: 60_000,
  }).trim();
}

function evalJs<T>(script: string): T {
  const out = execFileSync("agent-browser", ["--session", SESSION, "eval", "--stdin"], {
    input: script,
    encoding: "utf8",
    timeout: 60_000,
  }).trim();
  return JSON.parse(out) as T;
}

/** Retry an action until its element exists (queries load after the page text). */
function retry(action: () => string, timeoutMs = 15_000): string {
  const end = Date.now() + timeoutMs;
  for (;;) {
    try {
      return action();
    } catch (error) {
      if (Date.now() > end) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
    }
  }
}

const open = (path: string) => ab("open", `${servers.webUrl}${path}`);
const waitText = (text: string) => ab("wait", "--text", text);
const waitAdded = (name: string) => ab("wait", "--fn", `!!document.querySelector('[aria-label="${name} added"]')`);
const click = (role: string, name: string) => retry(() => ab("find", "role", role, "click", "--name", name, "--exact"));
const fill = (label: string, value: string) => retry(() => ab("find", "label", label, "fill", value));
/** Base UI keeps a closed list in the page. */
const OPEN_LIST = '[data-slot="select-content"][data-open]';
/** The page can move between the measured position and the mouse click. Click again when no list opens. */
const openSelect = (name: string) =>
  retry(() => {
    if (!evalJs<boolean>(`!!document.querySelector('${OPEN_LIST}')`))
      ab("find", "role", "combobox", "click", "--name", name);
    return ab("wait", "--timeout", "4000", "--fn", `!!document.querySelector('${OPEN_LIST} [role="option"]')`);
  }, 25_000);
/**
 * Choose one option of the Select `name`. The list moves to its place after it opens, so a mouse click at a
 * measured position can miss the option on a busy machine. This click goes to the element itself.
 */
function choose(name: string, option: string): void {
  retry(() => {
    if (!evalJs<boolean>(`!!document.querySelector('${OPEN_LIST}')`)) openSelect(name);
    const clicked = evalJs<boolean>(`(() => {
      const label = (e) => [...e.querySelectorAll("img[alt]")].map((i) => i.alt).concat(e.textContent).join(" ").trim();
      const item = [...document.querySelectorAll('${OPEN_LIST} [role="option"]')].find((e) => label(e) === ${JSON.stringify(option)});
      if (!item) return false;
      item.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" }));
      item.click();
      return true;
    })()`);
    if (!clicked) throw new Error(`No option: ${option}`);
    return ab("wait", "--fn", `!document.querySelector('${OPEN_LIST}')`);
  });
}
/** The picker of a Model Slot card (desktop). */
const PICKER = '[data-slot="popover-content"][data-open]';
const openPicker = (card: string) => {
  retry(() => ab("find", "role", "button", "click", "--name", card));
  ab("wait", "--fn", `!!document.querySelector('${PICKER} [role="radio"]')`);
};
/** Choose a provider, a Model, or an Effort level in the open picker. The click goes to the element itself, as in `choose`. */
const pick = (name: string) =>
  retry(() => {
    const clicked = evalJs<boolean>(`(() => {
      const label = (e) => e.getAttribute("aria-label") ?? [...e.querySelectorAll("img[alt]")].map((i) => i.alt).concat(e.textContent).join(" ").trim();
      const item = [...document.querySelectorAll('${PICKER} [role="radio"]')].find((e) => label(e) === ${JSON.stringify(name)});
      item?.click();
      return !!item;
    })()`);
    if (!clicked) throw new Error(`No choice: ${name}`);
    return "";
  });
const url = () => ab("get", "url");
const snapshot = () => ab("snapshot", "-i");

/** Check the rendered Vercel mark and its transparent background in both themes. */
function checkVercelLogo(scope: string) {
  const pixels = evalJs(`(async () => {
    const logo = document.querySelector(${JSON.stringify(scope + ' img[data-slot="app-logo"][alt="Vercel AI Gateway"]')});
    if (!logo) return null;
    await logo.decode();
    const root = document.documentElement;
    const dark = root.classList.contains("dark");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 16;
    const ctx = canvas.getContext("2d");
    try {
      return [false, true].map(enabled => {
        root.classList.toggle("dark", enabled);
        ctx.clearRect(0, 0, 16, 16);
        ctx.filter = getComputedStyle(logo).filter;
        ctx.drawImage(logo, 0, 0, 16, 16);
        return [...ctx.getImageData(8, 8, 1, 1).data, ctx.getImageData(0, 0, 1, 1).data[3]];
      });
    } finally {
      root.classList.toggle("dark", dark);
    }
  })()`);
  expect(pixels).toEqual([
    [0, 0, 0, 255, 0],
    [255, 255, 255, 255, 0],
  ]);
}

/** Replace a pre-filled input's value (select all, then insert). */
function replaceValue(id: string, value: string): void {
  ab(
    "eval",
    `(() => { const e = document.getElementById(${JSON.stringify(id)}); e.focus(); e.select(); return true; })()`,
  );
  ab("keyboard", "inserttext", value);
}

const focus = (selector: string) =>
  until(() =>
    evalJs<boolean>(
      `(() => { const e = document.querySelector(${JSON.stringify(selector)}); e?.focus(); return !!e && document.activeElement === e; })()`,
    ),
  );
const FOCUSED = `(document.activeElement.getAttribute("aria-label") ?? document.activeElement.textContent).trim()`;
/** Press a real key, then wait until the control with this name has the focus. */
async function pressTo(key: string, name: string): Promise<void> {
  ab("press", key);
  await until(() => evalJs<string>(FOCUSED) === name);
}
/** Enter opens a foldable part and Space closes it. Its button tells the state. */
async function foldsWithKeys(selector: string): Promise<void> {
  await focus(selector);
  for (const [key, open] of [
    ["Enter", "true"],
    ["Space", "false"],
  ] as const) {
    ab("press", key);
    await until(() => evalJs<string>(`document.activeElement.getAttribute("aria-expanded")`) === open);
    const content = `document.getElementById(document.activeElement.getAttribute("aria-controls"))`;
    if (open === "true") expect(evalJs<boolean>(`!!${content}?.textContent`)).toBe(true);
  }
}

/** Connect the fake Infisical from the open Vault page. */
async function connectInfisical(): Promise<void> {
  click("button", "Connect Infisical");
  waitText("Use a Machine Identity");
  replaceValue("infisical-siteUrl", servers.fakeUrl);
  fill("Client ID", "fake-client-id");
  fill("Project ID", "proj-e2e");
  fill("Client secret", "fake-client-secret-123");
  click("button", "Connect");
  await until(() => snapshot().includes('button "Infisical options"'));
}

/** Same-origin API call from the signed-in page (cookie auth). */
function api(method: string, path: string, body?: unknown): { status: number; json: unknown } {
  return evalJs(`(async () => {
    const r = await fetch(${JSON.stringify(path)}, {
      method: ${JSON.stringify(method)},
      headers: { "content-type": "application/json" },
      body: ${body === undefined ? "undefined" : JSON.stringify(JSON.stringify(body))},
    });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return JSON.stringify({ status: r.status, json });
  })().then((s) => JSON.parse(s))`);
}

/** As `api`, for a request that needs a fake service: the fakes run in this process, so it must not block. */
async function apiWithFakes(method: string, path: string, body?: unknown): Promise<unknown> {
  const script = `fetch(${JSON.stringify(path)}, {
    method: ${JSON.stringify(method)},
    headers: { "content-type": "application/json" },
    body: ${body === undefined ? "undefined" : JSON.stringify(JSON.stringify(body))},
  }).then(async (r) => ({ ok: r.ok, json: await r.json() }))`;
  const out = await new Promise<string>((resolve, reject) => {
    const args = ["--session", SESSION, "eval", script];
    execFile("agent-browser", args, { encoding: "utf8", timeout: 60_000 }, (error, stdout) =>
      error ? reject(error) : resolve(stdout),
    );
  });
  const answer = JSON.parse(out.trim()) as { ok: boolean; json: unknown };
  if (!answer.ok) throw new Error(`${method} ${path}: ${JSON.stringify(answer.json)}`);
  return answer.json;
}

async function until(fn: () => boolean | Promise<boolean>, timeoutMs = 20_000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!(await fn())) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 300));
  }
}

beforeAll(async () => {
  servers = await startF2Servers({
    webPort: Number(process.env["F2_WEB_PORT"] ?? 3102),
    emulatePort: Number(process.env["F2_EMULATE_PORT"] ?? 4116),
    fakePort: Number(process.env["F2_FAKE_PORT"] ?? 4198),
  });
  ab("set", "viewport", "1440", "900");
  open("/sign-in");
  const signUp = api("POST", "/api/auth/sign-up/email", {
    name: "Alex Adams",
    email: `f2-${crypto.randomUUID()}@example.test`,
    password: "password-e2e-1",
  });
  expect(signUp.status).toBe(200);
});

afterAll(() => {
  try {
    ab("close");
  } catch {
    // browser already gone
  }
  servers?.stop();
});

describe("Settings (lanes G, H)", () => {
  /** This server has no OAuth client, so the browser answers with both providers. */
  const PROVIDERS = "**/api/auth/desktop/providers";
  const showProviders = () => ab("network", "route", PROVIDERS, "--body", JSON.stringify(["google", "github"]));
  it("shows the current sign-in method, and offers only a password change for it", async () => {
    showProviders();
    open(`/chat/${BOT}?settings=account`);
    waitText("You only use your email and password now.");
    evalJs(
      `[...document.querySelectorAll("button")].find((b) => b.textContent.startsWith("Ways to sign in")).click() ?? true`,
    );
    waitText("Every way must use");
    expect(evalJs("location.search")).toBe("?settings=account&show=sign-in");
    const page = snapshot();
    expect(page).toContain("Link · GitHub");
    expect(
      evalJs(`(() => {
      const section = document.querySelector('[aria-label="Link · GitHub"]').closest('[data-slot="list-section"]');
      const identity = section.querySelectorAll('[data-slot="item-description"]')[1]?.textContent;
      const [google, github] = section.querySelectorAll('img[data-slot="app-logo"]');
      const root = document.documentElement;
      const dark = root.classList.contains("dark");
      try {
        root.classList.remove("dark");
        const lightFilter = getComputedStyle(github).filter;
        root.classList.add("dark");
        return [identity, !!section.querySelector("svg.lucide-mail"), google.naturalWidth > 0, github.naturalWidth > 0,
          lightFilter, getComputedStyle(google).filter, getComputedStyle(github).filter];
      } finally {
        root.classList.toggle("dark", dark);
      }
    })()`),
    ).toEqual([expect.stringMatching(/^f2-.*@example\.test$/), true, true, true, "none", "none", "invert(1)"]);
    // `Set password` never replaces a password, and the last method has no `Unlink`.
    expect(api("POST", "/api/settings/password", { newPassword: "another-e2e-password" }).status).toBe(403);
    click("button", "Email and password options");
    await until(() => snapshot().includes("menuitem "));
    expect(snapshot().match(/menuitem "[^"]*"/g)).toEqual(['menuitem "Change password"']);
    ab("press", "Escape");
  });
  it("shows why a provider is not linked, and its button works above Settings", () => {
    open(`/chat/${BOT}?settings=account&show=sign-in&linkFailed=github&error=email_does_not_match`);
    waitText("GitHub uses another email");
    expect(evalJs("location.search")).toBe("?settings=account&show=sign-in");
    // The Toast slides in, and a mouse click at a measured position misses a button that moves.
    ab(
      "wait",
      "--fn",
      `(() => {
        const { y } = document.querySelector("[data-sonner-toast]").getBoundingClientRect();
        const still = window.toastY === y;
        window.toastY = y;
        return still;
      })()`,
    );
    click("button", "Try again");
    // This server has no GitHub client, so the second attempt fails at once.
    waitText("Could not link GitHub");
    waitText("Every way must use");
    expect(snapshot()).toContain("Link · GitHub");
    ab("network", "unroute", PROVIDERS);
  });
  it("filters OpenRouter without changing the main Model", async () => {
    open(`/chat/${BOT}?settings=models&add=provider`);
    waitText("One company");
    waitText("OpenRouter");
    click("button", "Add OpenRouter");
    fill("OpenRouter key", "fake-openrouter-token-0001");
    click("button", "Save");
    waitAdded("OpenRouter");
    const main = { model: { vendor: "openrouter", model: "meta-llama/llama-4-maverick" }, effort: "medium" };
    expect(api("PUT", "/api/settings/models", { main, background: null, backup: null }).status).toBe(200);
    open(`/chat/${BOT}?settings=models&provider=openrouter`);
    waitText("In use");
    fill("Search models", "scout");
    await until(() => !ab("get", "text", "body").includes("In use"));
    waitText("All 1");
    ab("press", process.platform === "darwin" ? "Meta+a" : "Control+a");
    ab("press", "Backspace");
    await until(() => evalJs<boolean>('document.querySelector(\'input[placeholder="Search models"]\').value === ""'));
    waitText("In use");
    expect(api("GET", "/api/settings/models").json).toMatchObject({ main: { model: main.model } });
  });
  it("adds a provider with a key, then sets the model slots", async () => {
    open(`/chat/${BOT}?settings=models&add=provider`);
    waitText("One company");
    waitText("Workers AI");
    waitText("Vercel AI Gateway");
    checkVercelLogo('[data-slot="list-section"]');
    click("button", "Add Workers AI");
    waitText("Open Cloudflare");
    ab("fill", 'input[aria-label="Cloudflare account ID"]', "a".repeat(32));
    fill("Workers AI key", "fake-workers-test-token");
    click("button", "Save");
    waitAdded("Workers AI");
    open(`/chat/${BOT}?settings=models&provider=workers-ai`);
    const deepseek = "deepseek-ai/deepseek-v4.1-flash-1017";
    fill("Search models", deepseek);
    waitText("@cf/" + deepseek);
    click("button", "Add");
    await until(() => {
      const vendors = api("GET", "/api/settings/vendors").json as {
        vendor: string;
        models: { id: string; enabled: boolean }[];
      }[];
      return vendors.some(
        (v) => v.vendor === "workers-ai" && v.models.some((m) => m.id === "@cf/" + deepseek && m.enabled),
      );
    });
    open(`/chat/${BOT}?settings=models&add=provider`);
    click("button", "Add Vercel AI Gateway");
    fill("Vercel AI Gateway key", "fake-vercel-test-token");
    click("button", "Save");
    waitAdded("Vercel AI Gateway");
    click("button", "Add Anthropic");
    fill("Anthropic key", "sk-ant-e2e-fake-key-0001");
    click("button", "Save");
    waitAdded("Anthropic");
    // The key never comes back to the page.
    expect(ab("get", "html", "body")).not.toContain("sk-ant-e2e-fake-key-0001");

    click("button", "Back");
    waitText("Main model");
    openPicker("Main model");
    checkVercelLogo(PICKER);
    pick("Anthropic");
    pick("Anthropic Sonnet 5.5");
    await until(() => {
      const slots = api("GET", "/api/settings/models").json as { main: { model: { model: string } } | null };
      return slots.main?.model.model === "claude-sonnet-5-5" && /radio "Max"/.test(snapshot());
    });
    ab("press", "Escape");
    await until(() => !evalJs<boolean>(`!!document.querySelector('${PICKER}')`));
    openPicker("Background model");
    pick("Anthropic");
    pick("Anthropic Haiku 5.5");
    await until(() => {
      const slots = api("GET", "/api/settings/models").json as {
        main: { model: { model: string } } | null;
        background: { model: { model: string } } | null;
      };
      return slots.main?.model.model === "claude-sonnet-5-5" && slots.background?.model.model === "claude-haiku-5-5";
    });
  });

  it("connects Infisical (fake) and makes it the default for new secrets", async () => {
    open(`/chat/${BOT}?settings=vault`);
    waitText("Secret manager");
    await connectInfisical();
    click("radio", "Infisical");
    await until(() => /radio "Infisical" \[checked=true/.test(snapshot()));
    expect(ab("get", "html", "body")).not.toContain("fake-client-secret-123");
  });

  it("keeps a Secret that Infisical does not delete, and shows it as not available after Disconnect", async () => {
    const value = "e2e-infisical-value-0001";
    const infisical = (mode: "ok" | "refuse") =>
      fetch(`${servers.fakeUrl}/__fake/infisical`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode }),
      });
    const saved = () =>
      (api("GET", "/api/vault/secrets").json as { name: string; available: boolean }[]).find(
        (s) => s.name === "E2E_KEPT_TOKEN",
      );
    const askDelete = () => {
      click("button", "E2E_KEPT_TOKEN options");
      click("menuitem", "Delete");
      waitText("Delete E2E_KEPT_TOKEN?");
    };
    click("button", "Add secret");
    fill("Name", "E2E_KEPT_TOKEN");
    fill("Site", "api.example.test");
    fill("Value", value);
    click("button", "Save");
    await until(() => snapshot().includes('button "E2E_KEPT_TOKEN options"'));

    await infisical("refuse");
    askDelete();
    click("button", "Delete");
    waitText("Not deleted.");
    click("button", "Cancel");
    await until(() => snapshot().includes('button "Try to delete E2E_KEPT_TOKEN again"'));
    expect(saved()).toMatchObject({ available: true });
    await infisical("ok");

    click("button", "Infisical options");
    click("menuitem", "Disconnect");
    waitText("E2E_KEPT_TOKEN stops working.");
    click("button", "Disconnect");
    waitText("Not available");
    expect(saved()).toMatchObject({ available: false });

    await connectInfisical();
    await until(() => saved()?.available === true);
    // The later tests expect Infisical for new Secrets, as before this test.
    click("radio", "Infisical");
    await until(() => /radio "Infisical" \[checked=true/.test(snapshot()));
    expect(ab("get", "html", "body")).not.toContain(value);
    askDelete();
    click("button", "Delete");
    await until(() => !saved());
  });

  it("shows what an App can do, refuses a bad Composio key, then saves a good key and connects", async () => {
    open(`/chat/${BOT}?settings=apps&q=github`);
    // The catalog opens without a key. `Connect` in it opens the page of the App.
    click("button", "Connect GitHub");
    await until(() => url().includes("app=github"));
    waitText("What it can do");
    waitText("Public Composio list");
    click("button", "Connect GitHub");
    fill("Composio key", "ck-e2e-fake-rejected-0001");
    click("button", "Save and continue");
    // The fake Composio runs in this process, so the checks must not wait in the page.
    // `snapshot` has only controls, so it does not have this text.
    await until(() => ab("get", "text", "body").includes("Composio did not accept this key"), 30_000);
    const names = () => (api("GET", "/api/vault/secrets").json as Array<{ name: string }>).map((secret) => secret.name);
    expect(names()).not.toContain("COMPOSIO_API_KEY");
    expect(ab("get", "html", "body")).not.toContain("ck-e2e-fake-rejected-0001");
    fill("Composio key", "ck-e2e-fake-composio-0001");
    click("button", "Save and continue");
    // The sign-in starts without a second `Connect`: the Composio link opens in a new tab.
    await until(() => ab("tab", "list").includes("connect.composio.example/link/github"), 30_000);
    // Close the hand-off tab and go back to the app tab (tab ids vary per session).
    const tabs = ab("tab", "list").split("\n");
    const idOf = (line: string | undefined) => /\[(t\d+)\]/.exec(line ?? "")?.[1];
    expect(tabs.filter((t) => t.includes("connect.composio.example"))).toHaveLength(1);
    const handoff = idOf(tabs.find((t) => t.includes("connect.composio.example")));
    const app = idOf(tabs.find((t) => t.includes(servers.webUrl)));
    if (handoff) ab("tab", "close", handoff);
    if (app) ab("tab", app);
    expect(names()).toContain("COMPOSIO_API_KEY");
    const fake = (action: string, identity?: string) =>
      fetch(`${servers.fakeUrl}/__fake/composio/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ toolkit: "github", identity }),
      });
    await fake("connect", "first@example.com");
    // The account is new, so the page asks for its name. `Skip` keeps the address.
    await until(() => ab("get", "text", "body").includes("Name this account"), 30_000);
    waitText("first@example.com is connected.");
    click("button", "Skip");
    await until(() => snapshot().includes('button "Try in chat"'), 30_000);
    waitText("1 of 5");
    waitText("Add account");
    // No second sign-in page opened in that time.
    expect(ab("tab", "list")).not.toContain("connect.composio.example");

    // The sign-in expires at Composio. The connected list asks one time when it opens.
    await fake("expire");
    open(`/chat/${BOT}?settings=apps&show=connected`);
    await until(() => snapshot().includes('button "Sign in to GitHub"'), 30_000);
    waitText("Needs you");
    click("button", "Sign in to GitHub");
    const again = () =>
      idOf(
        ab("tab", "list")
          .split("\n")
          .find((t) => t.includes("connect.composio.example")),
      );
    await until(() => again() !== undefined, 30_000);
    ab("tab", "close", again()!);
    if (app) ab("tab", app);
    await fake("connect", "first@example.com");
    await until(() => !snapshot().includes('button "Sign in to GitHub"') && !snapshot().includes("Waiting…"), 30_000);
  });

  it("adds a second account with a name, and asks for a sign-in only for the account that expired", async () => {
    const signInPage = () =>
      /\[(t\d+)\]/.exec(
        ab("tab", "list")
          .split("\n")
          .find((t) => t.includes("connect.composio.example")) ?? "",
      )?.[1];
    const fake = (action: string, identity: string) =>
      fetch(`${servers.fakeUrl}/__fake/composio/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ toolkit: "github", identity }),
      });
    open(`/chat/${BOT}?settings=apps&app=github`);
    waitText("1 of 5");
    const home = /\[(t\d+)\]/.exec(
      ab("tab", "list")
        .split("\n")
        .find((t) => t.includes(servers.webUrl)) ?? "",
    )?.[1];
    retry(() => ab("find", "text", "Add account", "click"));
    await until(() => signInPage() !== undefined, 30_000);
    ab("tab", "close", signInPage()!);
    if (home) ab("tab", home);
    await fake("connect", "second@example.com");
    await until(() => ab("get", "text", "body").includes("Name this account"), 30_000);
    fill("Name", "Work");
    click("button", "Save");
    waitText("2 of 5");
    waitText("second@example.com");
    waitText("Bots that can use it");

    // One Bot gets the new account in its panel. Settings shows the same values (#234).
    type Choices = { appAccountChoices: Record<string, boolean> };
    const choices = () => (api("GET", `/api/bots/${BOT}/settings`).json as Choices).appAccountChoices;
    open(`/chat/${BOT}?panel=profile&view=apps&botApp=github`);
    waitText("uses first@example.com only. Work stays connected.");
    click("switch", "Work");
    await until(() => Object.values(choices()).join() === "true", 30_000);
    ab("find", "text", "Manage accounts", "click");
    await until(() => url().includes("settings=apps"));
    waitText("first@example.com, Work");
    // The next tests use one account.
    const [work] = Object.keys(choices());
    api("PATCH", `/api/bots/${BOT}/settings`, { appAccountChoices: { [work!]: false } });

    await fake("expire", "second@example.com");
    open(`/chat/${BOT}?settings=apps&app=github`);
    await until(() => snapshot().includes('button "Sign in to GitHub as Work"'), 30_000);
    expect(snapshot()).toContain('button "first@example.com options"');
    expect(snapshot()).toContain('button "Try in chat"');
  });

  it("starts a chat with a prompt of the App", async () => {
    open(`/chat/${BOT}?settings=apps&app=github`);
    click("button", "Sum up my open GitHub issues.");
    await until(() => !url().includes("settings="));
    const messages = () => api("GET", `/api/bots/${BOT}/messages`).json as Array<{ role: string }>;
    const isPrompt = (m: { role: string }) =>
      m.role === "user" && JSON.stringify(m).includes("Sum up my open GitHub issues.");
    const turns = () => api("GET", `/api/bots/${BOT}/turns`).json as Array<{ status: string }>;
    // The fake Model service does not have the Model of the earlier test, so the Turn ends without an answer.
    // After its end, a second prompt would be in the list too.
    await until(
      () =>
        messages().some(isPrompt) && turns().length > 0 && turns().every((t) => ["done", "failed"].includes(t.status)),
      30_000,
    );
    expect(messages().filter(isPrompt)).toHaveLength(1);
  });

  it("saves what to hear about for the User without a question for the browser permission", async () => {
    const chosen = `document.querySelector('[role="radio"][aria-checked="true"]')?.ariaLabel ?? null`;
    open(`/chat/${BOT}?settings=notifications`);
    await until(() => evalJs(chosen) === "Needs you");
    const permission = evalJs("Notification.permission");
    const read = () => {
      const saved = api("GET", "/api/settings/notifications").json as { needsYou: boolean; doneWhileAway: boolean };
      return [saved.needsYou, saved.doneWhileAway];
    };
    expect(read()).toEqual([true, false]);
    evalJs(`(document.querySelector('[role="radio"][aria-label="Everything"]').click(), true)`);
    await until(() => read().every(Boolean));
    open(`/chat/${BOT}?settings=notifications`);
    await until(() => evalJs(chosen) === "Everything");
    expect(evalJs("Notification.permission")).toBe(permission);
    // An earlier app can save results without `Needs you`. It is not a choice now.
    api("PUT", "/api/settings/notifications", { needsYou: false, doneWhileAway: true });
    expect(read()).toEqual([true, true]);
  });

  it("adds a custom MCP server and confirms its Action Classes", async () => {
    // The MCP server's bearer token lives in Vault, bound to the fake's host.
    open(`/chat/${BOT}?settings=vault`);
    waitText("Secret manager");
    click("button", "Add secret");
    fill("Name", "FAKE_MCP_TOKEN");
    fill("Site", new URL(servers.fakeUrl).host);
    fill("Value", FAKE_MCP_TOKEN);
    click("button", "Save");
    await until(() => snapshot().includes('button "FAKE_MCP_TOKEN options"'));

    open(`/chat/${BOT}?settings=apps&add=mcp`);
    waitText("Add custom MCP");
    fill("Name", "Records");
    fill("Server URL", `${servers.fakeUrl}/mcp/review`);
    choose("Header Secret", "FAKE_MCP_TOKEN");
    click("button", "Connect");
    await until(() => url().includes("mcp=mcp_"), 30_000);
    click("button", "Show 2 more");
    const review = snapshot();
    expect(review).toContain('combobox "lookup action class"');
    expect(review).toMatch(/combobox "delete_record action class".*Delete/);
    const classes = () =>
      (api("GET", "/api/mcp").json as { tools: { name: string; actionClass: string | null }[] }[])[0]!.tools;
    for (const [name, label] of [
      ["write", "Write"],
      ["send", "Send"],
      ["execute", "Run code"],
      ["spend", "Spend"],
    ] as const) {
      choose(`sample_${name} action class`, label);
    }
    expect(classes().map((t) => t.actionClass)).toEqual(Array(6).fill(null));
    click("button", "Add");
    await until(() => /button "Records Custom, 6 tools"/.test(snapshot()));
    expect(Object.fromEntries(classes().map((t) => [t.name, t.actionClass]))).toEqual({
      lookup: "read",
      delete_record: "destructive",
      sample_write: "write",
      sample_send: "send",
      sample_execute: "execute",
      sample_spend: "spend",
    });
  });

  it("installs a Skill only through the review page, then offers it in `/`", async () => {
    // Select a Model that the emulator serves, independent of the provider tests.
    await apiWithFakes("POST", "/api/vault/secrets", {
      name: "OPENAI_API_KEY",
      backend: "built-in",
      kind: "model-key",
      vendor: "openai",
      binding: MODEL_KEY_BINDINGS.openai,
      value: "sk-e2e-fake-openai-0001",
    });
    const main = { model: { vendor: "openai", model: "gpt-x" }, effort: "medium" };
    expect(api("PUT", "/api/settings/models", { main, background: null, backup: null }).status).toBe(200);
    open(`/chat/${BOT}?settings=skills&add=skill`);
    waitText("From a GitHub link");
    fill("GitHub link", "github.com/acme/skills/tree/main/skills/weekly-review");
    click("button", "Install");
    await until(() => url().includes("review=weekly-review"));
    // Nothing is installed yet: the review shows every file first.
    expect((api("GET", "/api/skills").json as unknown[]).length).toBe(0);
    const review = snapshot();
    expect(review).toContain("SKILL.md");
    expect(review).toContain("scripts/collect.sh");
    expect(ab("get", "text", "body")).toContain("pinned to commit");
    await foldsWithKeys('[data-testid="skill-review"] [data-slot="collapsible-trigger"]');
    click("button", "Install");
    await until(() => url().endsWith("settings=skills"));
    await until(() => /button "Weekly Review By acme/.test(snapshot()));
    const suggestions = api("GET", `/api/bots/${BOT}/suggestions?trigger=%2F`).json as Array<{ id: string }>;
    expect(suggestions.map((s) => s.id)).toContain("weekly-review");
    // The thread stayed mounted under Settings: `/` in the Composer now offers the new Skill.
    ab("press", "Escape");
    ab("eval", `document.querySelector('[contenteditable="true"]').focus(); true`);
    ab("keyboard", "type", "/");
    await until(() => /option "weekly[ -]review/i.test(snapshot()));
    // D2: picking it and sending invokes it. The message carries the slug, the server loads the Skill.
    ab("keyboard", "type", "week");
    ab("press", "Enter");
    ab("keyboard", "type", "plan");
    ab("press", "Enter");
    await until(() => JSON.stringify(api("GET", `/api/bots/${BOT}/messages`).json).includes("/weekly-review plan"));
    // Check the prompt at the fake Model. The invocation must stay out of logs.
    await until(async () => {
      const calls = (await (await fetch(`${servers.emulateUrl}/_ai/calls`)).json()) as CallRecord[];
      return calls.some(({ messages }) => {
        const contains = (role: "user" | "system", text: string) =>
          messages.some((m) => m.role === role && m.parts.some((p) => p.type === "text" && p.text.includes(text)));
        return (
          contains("user", "/weekly-review plan") &&
          contains("system", "List what happened this week, then three priorities.")
        );
      });
    }, 30_000);
    expect(servers.logs()).not.toContain("/weekly-review plan");
    expect(servers.logs()).not.toMatch(/"event":"skill\.invoked".*"skill":"weekly-review"/);
  });

  it("shows an update first, installs what its review shows, and removes the Skill", async () => {
    const reinstall = async () => {
      const review = await apiWithFakes("POST", "/api/skills/review", {
        source: "github",
        repo: "acme/skills",
        path: "skills/weekly-review",
      });
      await apiWithFakes("POST", "/api/skills", { reviewId: (review as { reviewId: string }).reviewId });
    };
    const body = () => ab("get", "text", "body");
    const installed = () => (api("GET", "/api/skills").json as unknown[]).length;
    // A new installation has no saved answer of an earlier update check.
    expect(api("DELETE", "/api/skills/weekly-review").status).toBe(200);
    await reinstall();
    await fetch(`${servers.fakeUrl}/__fake/skills/release`, { method: "POST" });

    open(`/chat/${BOT}?settings=skills`);
    await until(() => snapshot().includes('button "Review Weekly Review"'), 30_000);
    expect(body()).toContain("By acme · Version 1.3");
    click("button", "Review Weekly Review");
    await until(() => url().includes("review=update"), 30_000);
    await until(() => body().includes("Changes one script and one more file"));
    click("button", "Update");
    await until(() => url().endsWith("skill=weekly-review"), 30_000);
    await until(() => body().includes("1.3, commit 89abcde"), 30_000);
    expect(body()).not.toContain("Update 1.3 is ready");
    // The file is text on the page.
    expect(body()).toContain("# Weekly Review");

    const askToRemove = async () => {
      click("button", "Weekly Review options");
      await until(() => snapshot().includes('menuitem "Remove"'));
      click("menuitem", "Remove");
      await until(() => body().includes("Remove Weekly Review?"));
    };
    await askToRemove();
    click("button", "Cancel");
    await until(() => !body().includes("Remove Weekly Review?"));
    expect(installed()).toBe(1);
    await askToRemove();
    click("button", "Remove");
    await until(() => url().endsWith("settings=skills"));
    await until(() => body().includes("No Skills yet"));
    expect(installed()).toBe(0);
    await reinstall();
  });
});

describe("Bot Panel (lane J)", () => {
  it("changes the Policy preset; Spend can never become Allow", async () => {
    open(`/chat/${BOT}?panel=policy`);
    waitText("Before it acts");
    expect(snapshot()).toMatch(/tab "Policy" \[selected/);
    click("radio", "Act freely");
    await until(() => snapshot().includes('switch "Double-check risky steps"'));
    expect((api("GET", `/api/bots/${BOT}/settings`).json as { policy: { preset: string } }).policy.preset).toBe(
      "act-freely",
    );

    click("radio", "Custom");
    await until(() => url().includes("mode=custom"));
    openSelect("Spend level");
    const options = snapshot();
    expect(options).toMatch(/option "Ask"/);
    expect(options).toMatch(/option "Deny"/);
    expect(options).not.toMatch(/option "Allow"/);
    ab("press", "Escape");
    // The server refuses it too.
    const refused = api("PATCH", `/api/bots/${BOT}/policy`, { levels: { spend: "allow" } });
    expect(refused.status).toBe(409);
  });

  it("pauses the Bot and shows the saved state after a reload", async () => {
    const paused = () => (api("GET", `/api/bots/${BOT}/settings`).json as { paused: boolean }).paused;
    open(`/chat/${BOT}?panel=policy`);
    waitText("Pause this Bot");
    click("switch", "Pause this Bot");
    await until(paused);
    open(`/chat/${BOT}?panel=policy`);
    await until(() => /switch "Pause this Bot" \[checked=true/.test(snapshot()));
    click("switch", "Pause this Bot");
    await until(() => !paused());
  });

  it("works with the keyboard: Toggle Group, Radio Group and Tabs", async () => {
    open(`/chat/${BOT}?panel=policy`);
    waitText("Before it acts");
    click("radio", "Simple");
    await until(() => evalJs<boolean>(`!!document.querySelector('[data-slot="radio-group"] [aria-checked="true"]')`));

    // The arrows only move in a Toggle Group. Space chooses.
    await focus('[aria-label="Policy mode"] [aria-checked="true"]');
    await pressTo("ArrowRight", "Custom");
    expect(evalJs(`document.activeElement.getAttribute("aria-checked")`)).toBe("false");
    await pressTo("Home", "Simple");
    await pressTo("End", "Custom");
    ab("press", "Space");
    await until(() => evalJs(`document.activeElement.getAttribute("aria-checked")`) === "true");
    await pressTo("ArrowLeft", "Simple");
    ab("press", "Space");

    // In a Radio Group, Home and End only move, and an arrow also chooses.
    const radios = '[data-slot="radio-group"] [role="radio"]';
    await until(() => evalJs<boolean>(`!!document.querySelector('${radios}[aria-checked="true"]')`));
    const names = evalJs<string[]>(
      `[...document.querySelectorAll('${radios}')].map((e) => e.getAttribute("aria-label"))`,
    );
    const chosen = () =>
      evalJs<string>(`document.querySelector('${radios}[aria-checked="true"]').getAttribute("aria-label")`);
    const before = chosen();
    await focus(`${radios}[aria-checked="true"]`);
    await pressTo("Home", names[0]!);
    await pressTo("End", names.at(-1)!);
    expect(chosen()).toBe(before);
    await pressTo("ArrowDown", names[0]!);
    await until(() => chosen() === names[0]);
    await pressTo("ArrowDown", names[1]!);
    await until(() => chosen() === names[1]);
    await pressTo("Home", names[0]!);
    ab("press", "Space");
    await until(() => chosen() === names[0]);

    await focus('[role="tab"][aria-selected="true"]');
    for (const [key, tab] of [
      ["End", "Memory"],
      ["Home", "Profile"],
      ["ArrowRight", "Policy"],
    ] as const) {
      await pressTo(key, tab);
      await until(() => evalJs(`document.activeElement.getAttribute("aria-selected")`) === "true");
    }
  });
});

/**
 * Proof screenshots of every G/H/J screen at 1440×900, from the data the flows above created.
 * Only when `F2_SCREENS=<dir>` is set.
 */
describe.skipIf(!process.env["F2_SCREENS"])("Proof screenshots (F2_SCREENS)", () => {
  it("captures lanes G, H and J", async () => {
    const dir = process.env["F2_SCREENS"]!;
    const shot = (id: string) => ab("screenshot", `${dir}/${id}.png`);
    const visit = async (path: string, ready: string) => {
      open(`/chat/${BOT}${path}`);
      waitText(ready);
      await new Promise((r) => setTimeout(r, 800));
    };
    const mcp = (api("GET", "/api/mcp").json as Array<{ id: string }>)[0]!;

    const screens: Array<[string, string, string]> = [
      ["G1-account", "?settings=account", "Ways to sign in"],
      ["G8-general", "?settings=general", "Time zone"],
      ["G2-models", "?settings=models", "Main model"],
      ["G3-apps", "?settings=apps", "Start here"],
      ["G4-skills", "?settings=skills", "Weekly Review"],
      ["G5-vault", "?settings=vault", "Secret manager"],
      ["G6-computers", "?settings=computers", "Use command line"],
      ["G7-usage", "?settings=usage", "No limits yet"],
      ["G9-settings-notifications", "?settings=notifications", "Tell me about"],
      ["H1-models-anthropic", "?settings=models&provider=anthropic", "Key"],
      ["H4-add-provider", "?settings=models&add=provider", "OpenRouter"],
      ["G26-app", "?settings=apps&app=github", "Accounts"],
      ["G32-app-not-connected", "?settings=apps&app=notion", "What it can do"],
      ["H5-apps-search", "?settings=apps&q=lin", "Linear"],
      ["H6-add-skill", "?settings=skills&add=skill", "From a GitHub link"],
      ["H8-add-custom-mcp", "?settings=apps&add=mcp", "Server URL"],
      ["H9-review-mcp-tools", `?settings=apps&mcp=${mcp.id}`, "delete_record"],
      ["J1-profile", "?panel=profile", "Works with"],
      ["J2-policy-simple", "?panel=policy", "Before it acts"],
      ["J3-policy-custom", "?panel=policy&mode=custom", "Run code"],
      ["J4-memory", "?panel=memory", "Long-term memory"],
      ["J5-models", "?panel=profile&view=models", "Main model"],
      ["J6-apps", "?panel=profile&view=apps", "GitHub"],
      ["J25-app-accounts", "?panel=profile&view=apps&botApp=github", "Manage accounts"],
      ["J7-skills", "?panel=profile&view=skills", "Weekly Review"],
      ["J8-computers", "?panel=profile&view=computers", "Duck Bot cloud"],
      ["J9-policy-runs", "?panel=policy&view=runs", "Runs per day"],
    ];
    for (const [id, path, ready] of screens) {
      await visit(path, ready);
      shot(id);
    }

    // G83: the accounts of one Bot.
    await visit("?settings=apps&app=github", "Accounts");
    evalJs(
      `([...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent.startsWith("Chief of Staff")).click(), true)`,
    );
    waitText("Choose the accounts this Bot can use.");
    shot("G83-bot-accounts");

    // H2: provider search. H3: the model picker open.
    await visit("?settings=models&provider=anthropic", "Key");
    fill("Search models", "son");
    await new Promise((r) => setTimeout(r, 500));
    shot("H2-models-provider-search");
    await visit("?settings=models", "Main model");
    openPicker("Main model");
    await new Promise((r) => setTimeout(r, 500));
    shot("H3-model-picker");
    ab("press", "Escape");

    // H7: a fresh review of the installed Skill (Check for update).
    await visit("?settings=skills&add=skill", "From a GitHub link");
    fill("GitHub link", "github.com/acme/skills/tree/main/skills/weekly-review");
    click("button", "Install");
    await until(() => url().includes("review=weekly-review"));
    waitText("What it can do");
    shot("H7-skill-review");
  }, 600_000);
});
