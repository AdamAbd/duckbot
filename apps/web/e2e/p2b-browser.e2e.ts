import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * Phase 2 Wave B (M7) screens in a real browser against real workerd: the Kanban board
 * (filters, drag between columns, Lease line), the Task detail panel, a Task linked to a Channel
 * Thread (Task card in the Thread), `New task`, the OAuth consent screen, the sign-in that
 * continues an agent's authorization, and Settings → Apps → `Agents with access` with Remove.
 * Screenshots go to `P2B_SHOTS` (default: ~/.cache/duckbot/proof/p2b) at 1440×900.
 */

const SHOTS = process.env["P2B_SHOTS"];
/**
 * The agent's loopback redirect. It is on the app's own origin (a 404 page is fine): a page eval
 * during a cross-origin swap stalls the browser CLI's tab.
 */
const CALLBACK_PATH = "/agent-callback";
const redirectUri = () => `${servers.webUrl}${CALLBACK_PATH}`;
let servers: Servers;
let a: Browser;
const email = `p2b-ui-${crypto.randomUUID()}@example.test`;
const password = "password-e2e-1";

function shot(name: string) {
  if (SHOTS) a.screenshot(join(SHOTS, `${name}.png`));
}

/** A same-origin JSON call from the page (cookie session). Returns `{ status, body }`. */
function call<T = unknown>(path: string, method = "GET", body?: unknown): { status: number; body: T } {
  const init =
    body === undefined
      ? `{ method: ${JSON.stringify(method)} }`
      : `{ method: ${JSON.stringify(method)}, headers: { "content-type": "application/json" }, body: ${JSON.stringify(JSON.stringify(body))} }`;
  return a.js(
    `fetch(${JSON.stringify(path)}, ${init}).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }))`,
  );
}

interface TaskJson {
  id: string;
  status: string;
  thread: { channelSlug: string; threadId: string } | null;
  lease: unknown;
}

/** Register a public OAuth client (Dynamic Client Registration) and build a PKCE authorize URL. */
async function authorizeUrl(name: string): Promise<string> {
  const meta = (await (await fetch(`${servers.webUrl}/.well-known/oauth-authorization-server/api/auth`)).json()) as {
    authorization_endpoint: string;
    registration_endpoint: string;
  };
  const reg = await fetch(meta.registration_endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: name,
      redirect_uris: [redirectUri()],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      // A local agent: loopback http redirects are allowed only for native clients (RFC 8252).
      application_type: "native",
      scope: "tasks:read tasks:write channels:post bots:message offline_access",
    }),
  });
  if (reg.status >= 300) throw new Error(`registration failed (${reg.status}): ${await reg.text()}`);
  const { client_id } = (await reg.json()) as { client_id: string };
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const url = new URL(meta.authorization_endpoint);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id,
    redirect_uri: redirectUri(),
    scope: "tasks:read tasks:write channels:post bots:message",
    state: crypto.randomUUID(),
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: `${servers.webUrl}/mcp`,
  }).toString();
  return url.toString();
}

/** HTML5 drag and drop from a card to a column, with the browser's own DataTransfer. */
function drag(taskId: string, column: string) {
  a.js(`(() => {
    const card = document.querySelector('[data-task-id="${taskId}"]');
    const col = document.querySelector('section[aria-label="${column}"]');
    const dt = new DataTransfer();
    card.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt }));
    col.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
    col.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
    card.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: dt }));
    return true;
  })()`);
}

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

/**
 * After a click that leaves for another origin, wait before the next page call: a page eval
 * during the cross-origin swap stalls the CLI's tab.
 */
function settle(seconds = 4) {
  execFileSync("sleep", [String(seconds)]);
}

const cardIn = (column: string, title: string) =>
  `[...document.querySelectorAll('section[aria-label="${column}"] [data-slot="task-card"]')].some((c) => c.innerText.includes(${JSON.stringify(title)}))`;

beforeAll(async () => {
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  servers = await startServers({
    webPort: 3118,
    emulatePort: 4128,
    fakePort: 4188,
  });
  a = openBrowser(`p2b-${process.pid}`);
}, 240_000);

afterAll(() => {
  a?.close();
  servers?.stop();
});

const ids: Record<string, string> = {};

describe("M7 screens", () => {
  it("signs up and seeds Bots, Tasks and a Channel", () => {
    a.open(`${servers.webUrl}/sign-up`);
    a.waitText("Create your Duck Bot account", 60_000);
    a.fill("input[name=name]", "Alex Doe");
    a.fill("input[type=email]", email);
    a.fill("input[type=password]", password);
    a.clickButton("Create account");
    a.waitFor(`location.pathname === "/chat/chief-of-staff"`, 30_000);
    expect(
      call("/api/settings/models", "PUT", {
        main: { model: { vendor: "openai", model: "duckbot-echo" }, effort: "medium" },
        background: { model: { vendor: "openai", model: "duckbot-echo" }, effort: "low" },
        backup: null,
      }).status,
    ).toBe(200);
    call("/api/onboarding", "POST", { action: "skip" });
    expect(call("/api/bots", "POST", { name: "Research Bot", character: "research-bot" }).status).toBeLessThan(300);
    expect(call("/api/bots", "POST", { name: "Code Bot", character: "code-bot" }).status).toBeLessThan(300);
    const make = (key: string, body: Record<string, unknown>) => {
      const res = call<TaskJson>("/api/tasks", "POST", body);
      expect(res.status).toBe(201);
      ids[key] = res.body.id;
    };
    make("prices", { bot: "research-bot", title: "Collect competitor prices", labels: ["pricing"] });
    make("page", {
      bot: "code-bot",
      title: "Ship the price page",
      labels: ["web"],
      dependsOn: [ids["prices"]],
      link: "https://github.com/acme/shop/pull/42",
    });
    make("summary", { bot: "chief-of-staff", title: "Weekly summary", status: "blocked" });
    make("copy", { bot: "research-bot", title: "Draft launch copy", labels: ["pricing", "launch"] });
    expect(
      call("/api/channels", "POST", { name: "launch", description: "Launch work.", bots: ["code-bot"] }).status,
    ).toBeLessThan(300);
  });

  it("shows every Bot's Tasks on one board with origin, dependencies, labels and the PR", () => {
    a.open(`${servers.webUrl}/tasks?view=board`);
    a.waitFor(cardIn("To do", "Ship the price page"), 30_000);
    const page = a.js<string>(
      `[...document.querySelectorAll('[data-slot="task-card"]')].find((c) => c.innerText.includes("Ship the price page")).innerText`,
    );
    expect(page).toContain("Waits on 1 task");
    expect(page).toContain("PR #42");
    expect(page).toContain("Code Bot");
    expect(page).not.toMatch(/\$|USD|cost/i);
    expect(a.js<boolean>(cardIn("Blocked", "Weekly summary"))).toBe(true);
    const bounds = a.js<number[]>(`(() => {
      const column = document.querySelector('[data-slot="board-column"]').getBoundingClientRect();
      return [innerWidth, innerHeight, column.x, column.bottom];
    })()`);
    if (bounds[0] === 1440 && bounds[1] === 900) {
      expect(Math.abs(bounds[2]! - 338)).toBeLessThanOrEqual(2);
      expect(Math.abs(bounds[3]! - 876)).toBeLessThanOrEqual(2);
    }
    shot("M7-01-board");
  });

  it("filters by Bot, status and label", () => {
    a.open(`${servers.webUrl}/tasks?view=board&label=pricing`);
    a.waitFor(cardIn("To do", "Draft launch copy"), 30_000);
    expect(a.js<boolean>(cardIn("To do", "Ship the price page"))).toBe(false);
    shot("M7-02-board-label-filter");
    a.open(`${servers.webUrl}/tasks?view=board&bot=code-bot`);
    a.waitFor(cardIn("To do", "Ship the price page"), 30_000);
    expect(a.js<boolean>(cardIn("To do", "Collect competitor prices"))).toBe(false);
    a.open(`${servers.webUrl}/tasks?view=board&status=blocked`);
    a.waitFor(cardIn("Blocked", "Weekly summary"), 30_000);
    expect(a.js<number>(`document.querySelectorAll('section[data-slot="board-column"]').length`)).toBe(1);
  });

  it("drags a card to another column and the server saves it", () => {
    a.open(`${servers.webUrl}/tasks?view=board`);
    a.waitFor(cardIn("To do", "Collect competitor prices"), 30_000);
    drag(ids["prices"]!, "Done");
    a.waitFor(cardIn("Done", "Collect competitor prices"), 15_000);
    a.waitFor(`fetch("/api/tasks/${ids["prices"]}").then((r) => r.json()).then((t) => t.status === "done")`, 15_000);
    // The dependency is done: the next card no longer waits.
    a.waitFor(
      `![...document.querySelectorAll('[data-slot="task-card"]')].find((c) => c.innerText.includes("Ship the price page")).innerText.includes("Waits on")`,
      20_000,
    );
    shot("M7-03-board-after-drag");
  });

  it("puts a refused card back, keeps the Task and the filters in both views, and shows a removed Task", () => {
    // `prices` is in Done, and a Done Task can go only to To do.
    a.open(`${servers.webUrl}/tasks?view=board&bot=research-bot&task=${ids["prices"]}`);
    a.waitFor(cardIn("Done", "Collect competitor prices"), 30_000);
    drag(ids["prices"]!, "Blocked");
    a.waitText("It stays in its original column.", 15_000);
    expect(a.js<boolean>(cardIn("Done", "Collect competitor prices"))).toBe(true);
    shot("M22-7-move-refused");
    a.js(`[...document.querySelectorAll('[role="tab"]')].find((t) => t.innerText.trim() === "List").click()`);
    a.waitFor(
      `document.querySelector('[role="region"][aria-label="Done"]')?.innerText.includes("Collect competitor prices")`,
      15_000,
    );
    expect(a.js<string>("location.search")).toBe(`?bot=research-bot&task=${ids["prices"]}`);
    expect(a.js<boolean>(`!!document.querySelector('[data-slot="task-panel"]')`)).toBe(true);
    a.open(`${servers.webUrl}/tasks?bot=research-bot&task=task_missing`);
    a.waitText("Task no longer available", 30_000);
    a.clickButton("Back to tasks");
    a.waitFor(`location.search === "?bot=research-bot"`, 15_000);
    a.waitFor(
      `document.querySelector('[role="region"][aria-label="Done"]')?.innerText.includes("Collect competitor prices")`,
      15_000,
    );
  });

  it("shows the Lease line when a Bot claims a Task; the User can release it", () => {
    a.open(`${servers.webUrl}/tasks?view=board`);
    a.waitFor(cardIn("To do", "Ship the price page"), 30_000);
    // Code Bot claims through its own chat tool (the Echo Model calls `claim_task`).
    sendOverSocket("code-bot", `/tool claim_task ${JSON.stringify({ taskId: ids["page"] })}`);
    // The board has no active Task until the next one-minute check.
    a.waitFor(cardIn("In progress", "Ship the price page"), 75_000);
    a.waitFor(
      `[...document.querySelectorAll('[data-slot="task-card"]')].find((c) => c.innerText.includes("Ship the price page")).innerText.includes("Code Bot has it until")`,
      20_000,
    );
    a.open(`${servers.webUrl}/tasks?view=board&task=${ids["page"]}`);
    a.waitFor(`!!document.querySelector('[data-slot="task-panel"]')`, 30_000);
    a.waitText("Claimed by");
    a.waitText("Code Bot · until");
    a.waitText("Waits on");
    shot("M7-04-task-detail-lease");
    a.clickButton("Release");
    a.waitFor(
      `fetch("/api/tasks/${ids["page"]}").then((r) => r.json()).then((t) => t.status === "todo" && !t.lease)`,
      20_000,
    );
    a.waitFor(cardIn("To do", "Ship the price page"), 20_000);
  });

  it("shows Needs your Approval on the card and opens the Approval; the line goes after the decision", () => {
    expect(call("/api/bots/code-bot/policy", "PATCH", { preset: "ask-for-changes" }).status).toBe(200);
    a.open(`${servers.webUrl}/tasks?view=board&task=${ids["page"]}`);
    a.waitFor(`!!document.querySelector('[data-slot="task-panel"]')`, 30_000);
    // No reload from here on.
    sendOverSocket("code-bot", `/tasksend ${ids["page"]} bob@example.com`);
    const line = (selector: string) =>
      `document.querySelector('${selector}')?.innerText.includes("Needs your Approval")`;
    a.waitFor(`!!${line(`[data-task-id="${ids["page"]}"]`)}`, 75_000);
    a.waitFor(`!!${line('[data-slot="task-panel"]')}`, 20_000);
    shot("M22-8-task-needs-approval");
    a.clickButton("Open Approval");
    a.waitFor(`location.pathname === "/chat/code-bot"`, 20_000);
    a.waitFor(`[...document.querySelectorAll("button")].some((b) => b.innerText.trim() === "Deny")`, 30_000);
    shot("M22-8-approval-in-chat");
    a.clickButton("Deny", { last: true });
    a.waitFor(`fetch("/api/tasks/${ids["page"]}").then((r) => r.json()).then((t) => !t.approval)`, 20_000);
    a.open(`${servers.webUrl}/tasks?view=board`);
    a.waitFor(cardIn("In progress", "Ship the price page"), 30_000);
    a.waitFor(`!document.body.innerText.includes("Needs your Approval")`, 20_000);
  });

  it("starts a Channel Thread for a Task; the Thread shows the Task card", () => {
    a.open(`${servers.webUrl}/tasks?view=board&task=${ids["copy"]}`);
    a.waitFor(`!!document.querySelector('[data-slot="task-panel"]')`, 30_000);
    a.waitText("From you");
    a.clickButton("Discuss");
    a.waitText("Start a Thread in #launch about Draft launch copy.", 30_000);
    shot("M7-05-discuss-task");
    a.clickButton("Discuss", { last: true });
    a.waitFor(`location.pathname === "/channels/launch" && location.search.includes("thread=")`, 30_000);
    a.waitText("Task: Draft launch copy", 30_000);
    a.waitFor(`[...document.querySelectorAll("button")].some((b) => b.innerText.trim() === "Open task")`, 30_000);
    shot("M7-06-thread-task-card");
    a.clickButton("Open task", { last: true });
    a.waitFor(`location.pathname === "/tasks" && location.search.includes("task=${ids["copy"]}")`, 30_000);
  });

  it("adds a Task from New task", () => {
    a.open(`${servers.webUrl}/tasks?view=board`);
    a.clickButton("New task");
    a.fill("#task-title", "Check the pricing copy");
    shot("M7-07-new-task");
    a.clickButton("Create task");
    a.waitFor(cardIn("To do", "Check the pricing copy"), 30_000);
    a.waitFor(`location.search.includes("task=")`, 10_000);
  });

  it("shows the consent screen for an external agent and sends the code back on Allow", async () => {
    a.open(await authorizeUrl("Release Agent"));
    a.waitFor(`location.pathname === "/oauth/consent"`, 30_000);
    a.waitText("Allow Release Agent to use Duck Bot?", 30_000);
    a.waitText("It can never approve actions, read Secrets, change Policy, or delete Bots or Memory.");
    shot("M7-08-consent");
    a.clickButton("Allow");
    settle();
    a.waitFor(`location.pathname === "${CALLBACK_PATH}"`, 30_000);
    const back = new URL(a.url());
    expect(back.searchParams.get("code")).toBeTruthy();
  });

  it("lists the agent in Settings → Account and Remove cuts access", () => {
    a.open(`${servers.webUrl}/tasks?settings=account`);
    a.waitText("Agents with access", 30_000);
    a.waitText("Release Agent");
    a.open(`${servers.webUrl}/tasks?settings=account&show=agents`);
    a.waitText("They never see your Secrets.", 30_000);
    a.waitText("Release Agent");
    shot("M7-09-agents-with-access");
    a.clickButton("Remove Release Agent");
    a.waitText("Remove Release Agent?");
    a.clickButton("Remove", { last: true });
    a.waitText("No agents have access", 30_000);
  });

  it("shows an expired link, and gives no access", async () => {
    const link = await authorizeUrl("Late Agent");
    a.open(link);
    a.waitFor(`location.pathname === "/oauth/consent"`, 30_000);
    const consent = new URL(a.url());
    consent.searchParams.set("exp", String(Number(consent.searchParams.get("exp")) + 86_400));
    a.open(consent.toString());
    a.waitText("Allow Late Agent to use Duck Bot?", 30_000);
    a.clickButton("Allow");
    a.waitText("This link has expired", 30_000);
    expect(call<unknown[]>("/api/control-plane/agents").body).toEqual([]);
  });

  it("a signed-out User signs in and continues the agent's authorization", async () => {
    call("/api/auth/sign-out", "POST", {});
    a.open(await authorizeUrl("Night Agent"));
    a.waitFor(`location.pathname === "/sign-in" && location.search.includes("sig=")`, 30_000);
    a.fill("input[type=email]", email);
    a.fill("input[type=password]", password);
    shot("M7-10-sign-in-for-agent");
    a.clickButton("Sign in");
    settle();
    a.waitFor(`location.pathname === "/oauth/consent"`, 30_000);
    a.waitText("Allow Night Agent to use Duck Bot?", 30_000);
    a.clickButton("Deny");
    settle();
    a.waitFor(`location.pathname === "${CALLBACK_PATH}"`, 30_000);
    expect(new URL(a.url()).searchParams.get("error")).toBe("access_denied");
  });
});

describe("two Users in one browser", () => {
  const channelUrl = () => `${servers.webUrl}/channels/launch`;
  const composer = `document.querySelector('[contenteditable="true"]')`;
  const stored = () => a.js<string>("JSON.stringify(Object.entries(localStorage))");

  it("sign-out deletes the drafts, also with a second open tab", () => {
    const other = `p2b-other-${crypto.randomUUID()}@example.test`;
    a.open(channelUrl());
    a.typeInComposer("Draft of the first tab");
    a.waitFor(`JSON.stringify(Object.entries(localStorage)).includes("Draft of the first tab")`);
    a.newTab("second", channelUrl());
    a.waitFor(`${composer}?.innerText.includes("Draft of the first tab")`, 30_000);
    a.typeInComposer("Second tab: ");
    a.waitFor(`JSON.stringify(Object.entries(localStorage)).includes("Second tab: ")`);

    a.switchTab("t1");
    a.click('button[aria-label="Account menu"]');
    a.waitFor(
      `(() => { const item = [...document.querySelectorAll('[role="menuitem"]')].find((e) => __name(e) === "Log out"); item?.click(); return !!item; })()`,
    );
    a.waitFor(`location.pathname === "/sign-in"`, 30_000);
    expect(stored()).not.toMatch(/Draft of the first tab|Second tab/);
    a.switchTab("second");
    a.waitFor(`location.pathname === "/sign-in"`, 30_000);
    expect(stored()).not.toMatch(/Draft of the first tab|Second tab/);

    // The second User has a Channel with the same name.
    expect(call("/api/auth/sign-up/email", "POST", { name: "Sam Stone", email: other, password }).status).toBe(200);
    expect(call("/api/channels", "POST", { name: "launch", bots: ["chief-of-staff"] }).status).toBeLessThan(300);
    a.open(channelUrl());
    a.waitFor(`!!${composer}`, 30_000);
    expect(a.js<string>(`${composer}.innerText.trim()`)).toBe("");
    expect(stored()).not.toMatch(/Draft of the first tab|Second tab/);
  });
});
