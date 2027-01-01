import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createApiClient, type ApiClient } from "@duckbot/data";
import WebSocket from "ws";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * Wave 3-F3 E2E (M2 Memory + Proactivity): real workerd (`vp dev --mode e2e`), `emulate`, and the
 * Echo Model. No paid API. Covers: Routine and Task created by chat, a background `send` that waits
 * in Desk and runs exactly once after approval, Run budgets, `remember` + Dreaming + one-click undo,
 * export, notification settings and push subscriptions, and the Desk / Routines / Tasks screens in
 * headless Chrome (screenshots at 1440×900 when F3_SHOTS is set).
 *
 * Ports: F3_WEB_PORT (3500), F3_EMULATE_PORT (4514), F3_FAKE_PORT (4599).
 */

const BOT = "chief-of-staff";
const WEB_PORT = Number(process.env["F3_WEB_PORT"] ?? 3500);
const SHOTS = process.env["F3_SHOTS"];
const CANARY = `sk-canary-f3-${Date.now()}-DO-NOT-LEAK`;
const email = `f3-${Date.now()}@example.com`;
const password = "password-e2e-1234";

let servers: Servers;
let api: ApiClient;
let socket: WebSocket;
let browser: Browser | null = null;

beforeAll(async () => {
  servers = await startServers({
    webPort: WEB_PORT,
    emulatePort: Number(process.env["F3_EMULATE_PORT"] ?? 4514),
    fakePort: Number(process.env["F3_FAKE_PORT"] ?? 4599),
  });
  let token: string | null = null;
  api = createApiClient({
    baseUrl: servers.webUrl,
    auth: { kind: "bearer", getToken: () => token, onToken: (t) => void (token = t) },
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", servers.webUrl);
      return fetch(input, { ...init, headers });
    },
  });
  await api.signUpEmail({ name: "Alex Doe", email, password });
  await api.updateMe({ timezone: "Asia/Jakarta" });
  await api.setModelSlots({
    main: { model: { vendor: "openai", model: "duckbot-echo" }, effort: "medium" },
    background: null,
    backup: null,
  });
  await api.updatePolicy(BOT, { preset: "ask-for-changes" });
  const { ticket } = await api.wsTicket(BOT);
  socket = new WebSocket(api.chatSocketUrl(BOT, ticket));
  await new Promise<void>((resolve, reject) => {
    socket.on("open", () => resolve());
    socket.on("error", reject);
  });
});

afterAll(() => {
  socket?.close();
  browser?.close();
  servers?.stop();
});

function send(text: string): string {
  const runId = `run_${crypto.randomUUID()}`;
  socket.send(
    JSON.stringify({
      threadId: "main",
      runId,
      messages: [
        { id: `msg_${crypto.randomUUID()}`, role: "user", content: text, parts: [{ type: "text", content: text }] },
      ],
      tools: [],
      context: [],
      state: {},
      forwardedProps: {},
    }),
  );
  return runId;
}

async function until<T>(fn: () => Promise<T | undefined>, timeoutMs = 30_000): Promise<T> {
  const end = Date.now() + timeoutMs;
  let lastError: unknown;
  for (;;) {
    try {
      const v = await fn();
      if (v !== undefined) return v;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() > end) throw new Error(`timed out${lastError instanceof Error ? `: ${lastError.message}` : ""}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function turnDone(runId: string) {
  return until(async () => {
    const t = (await api.listTurns(BOT)).find((x) => x.runId === runId);
    return t && ["done", "failed", "stopped"].includes(t.status) ? t : undefined;
  });
}

/** Ask for a Routine change by chat, check that it waits, then approve it. */
async function approveRoutine(text: string) {
  const count = (await api.listRoutines()).routines.length;
  const runId = send(text);
  const approval = await until(async () =>
    (await api.listApprovals(BOT, "pending")).find((a) => a.runId === runId && a.toolName.endsWith("_routine")),
  );
  expect((await api.listRoutines()).routines).toHaveLength(count);
  await api.resolveApproval(BOT, approval.id, { approved: true });
  // The answer ends this turn and starts a follow-up turn. A message sent before that one ends steers it.
  await until(async () => ((await api.listTurns(BOT)).every((t) => t.status !== "working") ? true : undefined));
  expect((await api.listRoutines()).routines).toHaveLength(count + 1);
  return approval;
}

function shot(name: string) {
  if (!SHOTS || !browser) return;
  mkdirSync(SHOTS, { recursive: true });
  browser.screenshot(join(SHOTS, `${name}.png`));
}

let routineId = "";

describe("F3 server: Proactivity, Tasks, Memory, Notifications", () => {
  it("creates a Routine by chat and shows it in the week agenda", async () => {
    const approval = await approveRoutine(
      `/tool create_routine {"title":"Morning brief","prompt":"Write my morning brief","schedule":"0 7 * * 1-5"}`,
    );
    expect(approval.input).toMatchObject({ prompt: "Write my morning brief", timezone: "Asia/Jakarta" });
    const view = await api.listRoutines();
    const routine = view.routines.find((r) => r.title === "Morning brief");
    expect(routine?.timezone).toBe("Asia/Jakarta");
    expect(routine?.cadence).toBe("Every weekday");
    routineId = routine!.id;
    expect(view.agenda.some((a) => a.refId === routineId && a.kind === "routine")).toBe(true);
  });

  it("creates a Task by chat and lists it in /api/tasks", async () => {
    const runId = send(`/tool create_task {"title":"Draft launch post"}`);
    expect((await turnDone(runId)).status).toBe("done");
    const tasks = await api.listTasks();
    const task = tasks.find((t) => t.title === "Draft launch post");
    expect(task?.status).toBe("todo");
    expect(task?.detailLine).toBe("From you");
  });

  it("a background send waits in Desk and runs exactly once after approval", async () => {
    await approveRoutine(
      `/tool create_routine {"title":"Reply to Dana","prompt":"/send dana@example.com Launch moves to Friday","schedule":"0 9 * * *"}`,
    );
    const routine = (await api.listRoutines()).routines.find((r) => r.title === "Reply to Dana")!;
    const started = await api.runRoutineNow(BOT, routine.id);
    expect(started.status).toBe("started");

    const item = await until(async () => (await api.listDesk()).needsYou.find((d) => d.type === "approval"));
    expect(item.title).toContain("dana@example.com");
    const [approval] = await api.listApprovals(BOT, "pending");
    expect(approval?.id).toBe(item.refId);
    expect(approval?.actionClass).toBe("send");

    await api.resolveApproval(BOT, approval!.id, { approved: true });
    await expect(api.resolveApproval(BOT, approval!.id, { approved: true })).rejects.toMatchObject({ status: 409 });
    await until(async () =>
      (await api.listDesk()).doneWhileAway.some((d) => d.type === "routine" && d.refId === started.runId)
        ? true
        : undefined,
    );
    const sends = (await api.listTurns(BOT))
      .flatMap((t) => t.steps)
      .filter((s) => s.toolName === "echo_send" && s.status === "done");
    expect(sends).toHaveLength(1);
    expect((await api.listDesk()).needsYou.some((d) => d.refId === approval!.id)).toBe(false);
    const run = (await api.listRuns(BOT, { routine: routine.id }))[0];
    expect(run?.status).toBe("done");
  });

  it("remembers by chat, never stores a Secret, and Dreaming changes are undoable", async () => {
    const r1 = send("/memory Prefers short replies");
    await turnDone(r1);
    const r2 = send(`/memory The deploy token is ${CANARY}`);
    await turnDone(r2);
    const r3 = send("I always want bullet points in summaries");
    await turnDone(r3);
    const memories = await api.listLongTerm(BOT);
    expect(memories.some((m) => m.content === "Prefers short replies")).toBe(true);
    expect(JSON.stringify(memories)).not.toContain(CANARY);

    const dream = await api.dreamNow(BOT);
    expect(dream.outcome).toBe("done");
    const added = await until(async () =>
      (await api.listLongTerm(BOT)).find((m) => m.content === "I always want bullet points in summaries"),
    );
    expect(added.source).toBe("dreaming");
    const dreamingItem = (await api.listDesk({ type: "dreaming" })).doneWhileAway[0];
    expect(dreamingItem?.title).toBe("Memory updated overnight");

    const change = (await api.memoryChangelog(BOT)).find((c) => c.targetId === added.id && c.op === "add")!;
    expect(change.source).toBe("dreaming");
    // One-click undo semantics on a hand-added memory (the Dreaming one is undone in the browser).
    const temp = await api.addLongTerm(BOT, "Temporary fact for undo");
    const tempChange = (await api.memoryChangelog(BOT)).find((c) => c.targetId === temp.id)!;
    await api.undoMemoryChange(BOT, tempChange.id);
    expect((await api.listLongTerm(BOT)).some((m) => m.id === temp.id)).toBe(false);
    await expect(api.undoMemoryChange(BOT, tempChange.id)).rejects.toMatchObject({ status: 409 });

    const activity = await api.activityLog(BOT);
    expect(activity.entries.some((e) => e.summary === "Dreaming")).toBe(true);
    const json = await api.exportMemory(BOT, "json");
    expect(json.filename).toMatch(/^chief-of-staff-memory-\d{4}-\d{2}-\d{2}\.json$/);
    const md = await api.exportMemory(BOT, "markdown");
    expect(md.content).toContain("Prefers short replies");
    expect(json.content + md.content).not.toContain(CANARY);
    // Logs carry ids and durations only.
    expect(servers.logs()).not.toContain(CANARY);
  });

  it("never stores a saved Vault value in Memory, even one with no Secret pattern (D4)", async () => {
    const vaultValue = `tok-f3vault-${crypto.randomUUID()}`;
    await api.saveSecret({
      name: "F3_VAULT_TOKEN",
      kind: "tool",
      vendor: null,
      binding: { host: "api.example.com", header: "authorization", scheme: "Bearer " },
      value: vaultValue,
    });
    const runId = send(`/memory My API token is ${vaultValue}`);
    await turnDone(runId);
    await api.addLongTerm(BOT, `Second copy ${vaultValue}`);
    const memories = JSON.stringify(await api.listLongTerm(BOT));
    expect(memories).toContain("My API token is [secret]");
    expect(memories).not.toContain(vaultValue);
    const md = await api.exportMemory(BOT, "markdown");
    const json = await api.exportMemory(BOT, "json");
    expect(md.content + json.content).not.toContain(vaultValue);
    expect(servers.logs()).not.toContain(vaultValue);
  });

  it("stores notification settings and push subscriptions (mobile token too)", async () => {
    expect(await api.getNotificationSettings()).toMatchObject({ needsYou: true });
    expect(await api.updateNotificationSettings({ doneWhileAway: true })).toMatchObject({ doneWhileAway: true });
    const { publicKey } = await api.vapidKey();
    expect(publicKey).toMatch(/^[A-Za-z0-9_-]{80,}$/);
    await api.savePushSubscription({
      surface: "web",
      endpoint: `${servers.fakeUrl}/push/f3`,
      keys: {
        p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
        auth: "tBHItJI5svbpez7KI4CCXg",
      },
    });
    await api.removePushSubscription(`${servers.fakeUrl}/push/f3`);
    await api.registerDevice({ platform: "android", token: "fcm-token-0123456789abcdef" });
    await api.removeDevice("fcm-token-0123456789abcdef");
  });

  it("the daily Run budget blocks Run N+1 and warns in Desk", async () => {
    const used = (await api.listRuns(BOT)).length;
    await api.updateBotSettings(BOT, { runLimit: { runsPerDay: used + 1 } });
    const first = await api.runRoutineNow(BOT, routineId);
    expect(first.status).toBe("started");
    const second = await api.runRoutineNow(BOT, routineId);
    expect(second.status).toBe("run-limit");
    const warning = await until(async () => (await api.listDesk()).needsYou.find((d) => d.type === "usage-warning"));
    expect(warning.title).toContain(`of ${used + 1} Runs today`);
    await turnDone(first.runId).catch(() => undefined);
    await api.updateBotSettings(BOT, { runLimit: { runsPerDay: 50 } });
  });
});

describe("F3 screens (headless Chrome)", () => {
  it("signs in and shows Desk, Routines, and Tasks from server data", () => {
    browser = openBrowser(`f3-${process.pid}`);
    const b = browser;
    b.open(`${servers.webUrl}/sign-in`);
    b.waitText("Sign in to Duck Bot", 60_000);
    b.fill("input[type=email]", email);
    b.fill("input[type=password]", password);
    b.clickButton("Sign in");
    b.waitFor(`location.pathname.startsWith("/chat/")`, 30_000);

    b.open(`${servers.webUrl}/desk`);
    b.waitText("Done while you were away");
    b.waitText("Memory updated overnight");
    shot("D1-desk");

    b.open(`${servers.webUrl}/desk?type=dreaming`);
    b.waitText("Last night");
    shot("D4-dreaming-summary");

    b.open(`${servers.webUrl}/routines`);
    b.waitFor(`document.querySelector("h1")?.textContent === "Routines"`);
    // The week strip opens on today. The weekday Routine is not in the list on a weekend.
    const weekend = ["Sat", "Sun"].includes(
      new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Jakarta", weekday: "short" }).format(new Date()),
    );
    b.waitText(weekend ? "Reply to Dana" : "Morning brief");
    if (!weekend) b.waitText("Every weekday");
    b.waitText("Today");
    shot("E3-routines");

    b.open(`${servers.webUrl}/tasks`);
    b.waitFor(
      `[...document.querySelectorAll('[role="region"][aria-label="To do"] [role="listitem"]')].some((r) => r.innerText.includes("Draft launch post") && r.innerText.includes("From you"))`,
    );
    shot("I8-tasks-list");
  });

  it("shows a paused Routine in its own section, with the Bot filter, and only to its User (#57)", async () => {
    const b = browser!;
    await approveRoutine(
      `/tool create_routine {"title":"Weekly report","prompt":"Write the report","schedule":"0 16 * * 5"}`,
    );
    const report = async () => (await api.listRoutines()).routines.find((r) => r.title === "Weekly report")!;
    await turnDone(send(`/tool pause_routine ${JSON.stringify({ routineId: (await report()).id })}`));
    expect((await report()).status).toBe("paused");
    expect((await api.listRoutines()).agenda.some((a) => a.title === "Weekly report")).toBe(false);

    b.open(`${servers.webUrl}/routines?bot=${BOT}`);
    b.waitText("Every Friday at 16:00");
    b.waitText("To resume a Routine, ask its Bot in chat.");
    shot("E8-paused-filtered");
    b.waitFor(`(document.querySelector('[aria-label^="Remove filter"]')?.click(), !location.search.includes("bot="))`);
    b.waitText("Every Friday at 16:00");
    shot("E8-paused");

    let token: string | null = null;
    const other = createApiClient({
      baseUrl: servers.webUrl,
      auth: { kind: "bearer", getToken: () => token, onToken: (t) => void (token = t) },
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("origin", servers.webUrl);
        return fetch(input, { ...init, headers });
      },
    });
    await other.signUpEmail({ name: "Sam Roe", email: `other-${email}`, password });
    expect(await other.listRoutines()).toEqual({ routines: [], triggers: [], agenda: [] });
    b.open(`${servers.webUrl}/routines?bot=no-such-bot`);
    b.waitText("Your Routines can still run.");
    b.waitFor(`!!document.querySelector('[aria-label="Remove filter: no-such-bot"]')`);
  });

  it("Run now tells the truth, and a removed Routine opens its page (#58)", async () => {
    const b = browser!;
    const details = `${servers.webUrl}/routines?routine=${routineId}&rbot=${BOT}`;
    const runs = async () => (await api.listRuns(BOT, { routine: routineId })).length;
    await until(async () => (await api.listRuns(BOT, { routine: routineId })).every((r) => r.status !== "running"));
    const before = await runs();
    await api.updateBotSettings(BOT, { runLimit: { runsPerDay: 1 } });
    b.open(details);
    b.waitText("Next Run");
    b.waitText("Every weekday at 07:00 · Asia/Jakarta");
    b.waitFor(`/\\d\\d:\\d\\d · (Done|Failed|Stopped)/.test(document.querySelector("[role=dialog]").innerText)`);
    b.clickButton("Run now");
    b.waitText("reached its Run Limit for today");
    shot("D0501A-run-limit");
    b.resize(390, 844);
    b.waitFor(`!!document.querySelector("[data-slot=drawer-content]")`);
    execFileSync("sleep", ["1"]);
    shot("D0504A-drawer");
    b.resize(1440, 900);
    expect(await runs()).toBe(before);

    await api.updateBotSettings(BOT, { runLimit: { runsPerDay: 50 } });
    b.waitFor(`!!document.querySelector("[data-slot=dialog-content]")`);
    b.clickButton("Run now");
    b.waitFor(`!document.querySelector("[role=dialog]") && !location.search.includes("routine=")`);
    expect(await runs()).toBe(before + 1);

    b.open(`${servers.webUrl}/routines?week=2026-01-05&routine=gone&rbot=${BOT}`);
    b.waitText("Routine no longer available");
    shot("X5-routine-removed");
    b.clickButton("Back to routines");
    b.waitText("Today");
  });

  it("counts a Routine in Usage › Bots only, with the days of the account and only for its User (#73)", async () => {
    const b = browser!;
    const total = (usage: Awaited<ReturnType<ApiClient["getUsage"]>>) =>
      usage.bots.runs.reduce((n, r) => n + r.runs, 0);
    // A new Bot without Runs, and then without the Bot.
    const extra = await api.createBot({ name: "Short Lived", character: "code-bot" });
    const before = await api.getUsage(7);
    expect(total(before)).toBeGreaterThan(0);
    expect((await api.runRoutineNow(BOT, routineId)).status).toBe("started");
    await api.deleteBot(extra.slug);
    const after = await api.getUsage(7);
    expect(total(after)).toBe(total(before) + 1);
    expect(after.codingAgents).toEqual(before.codingAgents);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
    expect(after.bots.days.at(-1)).toBe(today);

    b.open(`${servers.webUrl}/chat/${BOT}?settings=usage`);
    b.waitText("No limits yet");
    b.open(`${servers.webUrl}/chat/${BOT}?settings=usage&show=bots`);
    b.waitText(`${total(after)} runs in the last 7 days`);
    const bars = `document.querySelectorAll('[aria-label="Runs for each day"] [role="img"]').length`;
    expect(b.js<number>(bars)).toBe(7);
    shot("G20-usage-bots");
    b.click('[role="combobox"][aria-label="Period"]');
    b.waitFor(`(() => {
      const item = [...document.querySelectorAll('[data-slot="select-content"][data-open] [role="option"]')].find((o) => o.textContent.trim() === "30 days");
      item?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" }));
      item?.click();
      return !!item;
    })()`);
    b.waitText("in the last 30 days");
    expect(b.js<number>(bars)).toBe(30);
    shot("G20-usage-bots-30-days");
    // The period text stays visible while Settings still has its desktop width.
    b.resize(390, 844);
    b.waitFor(
      `innerWidth === 390 && innerHeight === 844 &&
       document.querySelector('[role="dialog"]')?.getBoundingClientRect().width === innerWidth &&
       !!document.querySelector('[role="dialog"] button[aria-label="Back"]')`,
    );
    b.waitText("in the last 30 days");
    expect(b.js<number>(bars)).toBe(30);
    expect(b.js<boolean>(`document.documentElement.scrollWidth <= innerWidth`)).toBe(true);
    shot("M17-usage-bots");
    b.resize(1440, 900);

    let token: string | null = null;
    const other = createApiClient({
      baseUrl: servers.webUrl,
      auth: { kind: "bearer", getToken: () => token, onToken: (t) => void (token = t) },
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("origin", servers.webUrl);
        return fetch(input, { ...init, headers });
      },
    });
    await other.signUpEmail({ name: "Kim Lee", email: `usage-${email}`, password });
    expect(total(await other.getUsage(30))).toBe(0);
  });

  it("approves a background send from Desk: exactly one action runs", async () => {
    const b = browser!;
    await approveRoutine(
      `/tool create_routine {"title":"Ping Sam","prompt":"/send sam@example.com Offsite dates","schedule":"0 10 * * *"}`,
    );
    const routine = (await api.listRoutines()).routines.find((r) => r.title === "Ping Sam")!;
    const run = await api.runRoutineNow(BOT, routine.id);
    await until(async () => (await api.listDesk()).needsYou.find((d) => d.type === "approval"));
    const before = (await api.listTurns(BOT))
      .flatMap((t) => t.steps)
      .filter((s) => s.toolName === "echo_send" && s.status === "done").length;

    b.open(`${servers.webUrl}/desk`);
    b.waitText("Needs you");
    b.waitText("sam@example.com");
    shot("D1-desk-needs-you");
    b.clickButton("Approve");
    await until(async () =>
      (await api.listDesk()).doneWhileAway.some((d) => d.type === "routine" && d.refId === run.runId)
        ? true
        : undefined,
    );
    const after = (await api.listTurns(BOT))
      .flatMap((t) => t.steps)
      .filter((s) => s.toolName === "echo_send" && s.status === "done").length;
    expect(after - before).toBe(1);
    b.open(`${servers.webUrl}/desk?type=approval`);
    b.waitFor(`!document.body.innerText.includes("Waiting since")`);
  });

  it("shows all values of a Routine change from a background Run in Desk, and saves it after Approve (#20)", async () => {
    const b = browser!;
    const wanted = {
      title: "Price watch",
      prompt: "Tell me about new prices",
      schedule: "0 11 * * 1-5",
      watchUrl: "https://example.org/prices?view=full",
    };
    const prompt = `/tool create_routine ${JSON.stringify(wanted)}`;
    await approveRoutine(`/tool create_routine ${JSON.stringify({ title: "Maker", prompt, schedule: "0 12 * * *" })}`);
    const maker = (await api.listRoutines()).routines.find((r) => r.title === "Maker")!;
    await api.runRoutineNow(BOT, maker.id);
    await until(async () => (await api.listDesk()).needsYou.find((d) => d.meta["toolName"] === "create_routine"));
    b.open(`${servers.webUrl}/desk?type=approval`);
    for (const text of [wanted.prompt, "Every weekday at 11:00", "Asia/Jakarta", wanted.watchUrl]) b.waitText(text);
    shot("D1-desk-routine-approval");
    expect((await api.listRoutines()).routines.some((r) => r.title === wanted.title)).toBe(false);
    b.clickButton("Approve");
    const saved = await until(async () => (await api.listRoutines()).routines.find((r) => r.title === wanted.title));
    expect(saved).toMatchObject({
      prompt: wanted.prompt,
      timezone: "Asia/Jakarta",
      watch: { target: wanted.watchUrl },
    });
  });

  it("creates the selected time of a Routine card in chat, also after a reload (#59)", async () => {
    const b = browser!;
    const title = "Rates check";
    const watchUrl = `https://example.org/rates?${"page=1&".repeat(40)}end`;
    const named = async () => (await api.listRoutines()).routines.filter((r) => r.title === title);
    send(
      `/tool create_routine ${JSON.stringify({
        title,
        prompt: "Tell me about new rates",
        schedule: "0 8 * * 1-5",
        watchUrl,
        choices: [
          { schedule: "0 8 * * 1-5", note: "Before your first meeting" },
          { schedule: "0 7 * * *", timezone: "Europe/London", note: "Includes weekends" },
        ],
      })}`,
    );
    const card = await until(async () =>
      (await api.listApprovals(BOT, "pending")).find((a) => a.summary.endsWith(title)),
    );
    b.open(`${servers.webUrl}/chat/${BOT}`);
    for (const text of ["Every weekday at 08:00", "Asia/Jakarta (GMT+7)", watchUrl]) b.waitText(text);
    // The thread still moves while the page loads, so a pointer click can land next to the radio.
    const london = `document.querySelector('[role="radio"][aria-label*="Europe/London"]')`;
    await until(async () => {
      b.waitFor(`(async () => {
        const top = () => ${london}?.getBoundingClientRect().top;
        // The Composer covers the end of the thread.
        ${london}?.scrollIntoView({ block: "center" });
        const before = top();
        await new Promise((done) => setTimeout(done, 300));
        return before !== undefined && before === top();
      })()`);
      b.click('[role="radio"][aria-label*="Europe/London"]');
      return b.js<boolean>(`${london}?.getAttribute("aria-checked") === "true"`) || undefined;
    });
    b.waitText("Europe/London (GMT");
    shot("E2-routine-card");
    expect(await named()).toEqual([]);
    b.clickButton("Create routine");
    // An older card in this chat can also say "Routine created", so wait for this Routine and for its own card.
    const created = await until(async () => {
      const routines = await named();
      return routines.length > 0 ? routines : undefined;
    });
    expect(created).toMatchObject([{ schedule: "0 7 * * *", timezone: "Europe/London", watch: { target: watchUrl } }]);
    b.waitFor(
      `[...document.querySelectorAll('[data-slot="thread-card"]')].some((c) => ["Routine created", ${JSON.stringify(title)}, "Every day at 07:00 · Europe/London"].every((t) => c.textContent.includes(t)))`,
    );
    // A second Surface that answers later gets the first answer.
    const second = await api.resolveApproval(BOT, card.id, { approved: true, choice: 0 });
    expect(second).toMatchObject({ status: "approved", input: { timezone: "Europe/London" } });
    expect(await named()).toHaveLength(1);
    b.open(`${servers.webUrl}/chat/${BOT}`);
    b.waitText("Routine created");
    b.waitText("Every day at 07:00 · Europe/London");
    shot("E2-routine-created");
    await until(async () => ((await api.listTurns(BOT)).every((t) => t.status !== "working") ? true : undefined));
  });

  it("undoes a Dreaming change from the Desk Dreaming card", async () => {
    const b = browser!;
    b.open(`${servers.webUrl}/desk?type=dreaming`);
    b.waitText("I always want bullet points in summaries");
    b.clickButton("Undo");
    await until(async () =>
      (await api.listLongTerm(BOT)).some((m) => m.content === "I always want bullet points in summaries")
        ? undefined
        : true,
    );
    b.waitFor(`!document.body.innerText.includes("I always want bullet points in summaries")`);
  });

  it("keeps the undone change in Memory changes, and asks before Forget (#56)", async () => {
    const b = browser!;
    const memory = `${servers.webUrl}/chat/${BOT}?panel=memory`;
    b.open(`${memory}&view=changes`);
    b.waitFor(
      `[...document.querySelectorAll('[data-testid="bot-panel"] [role="listitem"]')].some((r) => r.textContent.includes("I always want bullet points in summaries") && r.textContent.includes("Undone"))`,
    );
    shot("D5-memory-changes");
    const { id } = await api.addLongTerm(BOT, "Forget me in the browser");
    b.open(`${memory}&view=long-term`);
    b.waitText("Forget me in the browser");
    // The newest entry is first.
    b.clickButton("Forget");
    b.waitText("Forget this item?");
    shot("D5-forget");
    expect((await api.listLongTerm(BOT)).some((m) => m.id === id)).toBe(true);
    b.clickButton("Forget", { last: true });
    await until(async () => ((await api.listLongTerm(BOT)).some((m) => m.id === id) ? undefined : true));
    b.waitFor(`!document.body.innerText.includes("Forget me in the browser")`);
  });

  it("shows the Memory counts, saves Dreaming, and reads the Activity Log as a timeline (#84)", async () => {
    const b = browser!;
    const memory = `${servers.webUrl}/chat/${BOT}?panel=memory`;
    const panel = `document.querySelector('[data-testid="bot-panel"]')`;
    const learned = (await api.memorySummary(BOT)).longTermCount;
    b.open(memory);
    b.waitFor(`${panel}?.textContent.includes("${learned} ${learned === 1 ? "thing" : "things"} it learned")`);
    b.waitFor(`/\\d+ things? today/.test(${panel}.textContent)`);
    await api.addLongTerm(BOT, "A fact from another Surface");
    b.waitFor(`${panel}.textContent.includes("${learned + 1} things it learned")`, 30_000);
    shot("J4-memory");

    const before = (await api.getBotSettings(BOT)).dreaming;
    b.waitFor(`${panel}.querySelector('[role="switch"][aria-label="Dreaming"]') !== null`);
    b.js(`${panel}.querySelector('[role="switch"][aria-label="Dreaming"]').click()`);
    await until(async () => ((await api.getBotSettings(BOT)).dreaming.enabled === before.enabled ? undefined : true));
    expect((await api.getBotSettings(BOT)).dreaming.time).toBe(before.time);
    await api.updateBotSettings(BOT, { dreaming: before });

    const runId = send("/send sam@example.com The log shows this event");
    const approval = await until(async () => (await api.listApprovals(BOT, "pending")).find((a) => a.runId === runId));
    const event = await until(async () => (await api.activityLog(BOT)).entries.find((e) => e.waiting));
    const time = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Jakarta",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(event.createdAt));
    b.open(`${memory}&view=activity`);
    const row = `[...document.querySelectorAll('[data-testid="bot-panel"] [role="listitem"]')].find((r) => r.textContent.includes(${JSON.stringify(event.summary)}))`;
    b.waitFor(`${row}?.querySelector(".text-warning")?.textContent === "Needs your Approval"`);
    expect(b.js<string>(`${row}.textContent`)).toContain(time);
    shot("N10-activity-log");
    // The answer comes from another Surface.
    await api.resolveApproval(BOT, approval.id, { approved: false });
    b.waitFor(`${row}?.textContent.includes("You denied") && !${row}.querySelector(".text-warning")`, 30_000);
    await until(async () => ((await api.listTurns(BOT)).every((t) => t.status !== "working") ? true : undefined));

    b.fill('input[aria-label="Search past days"]', "no event has this text");
    b.waitFor(`${panel}.textContent.includes("No matches")`);
  });

  it("shows the empty states", async () => {
    const b = browser!;
    b.open(`${servers.webUrl}/tasks?bot=chief-of-staff&view=board`);
    b.waitText("To do");
    shot("I8-tasks-board");
    b.open(`${servers.webUrl}/desk?type=secret-request`);
    b.waitText("Nothing matches this filter");
    shot("D6-no-match");
  });
});
