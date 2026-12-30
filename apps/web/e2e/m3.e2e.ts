import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApiClient, type ApiClient, type ApiError } from "@duckbot/data";
import { codingApproval, standInModel, type CodingRun } from "@duckbot/domain";
import { FakeDaemon, makeGitRepo } from "@duckbot/harness/testing";
import WebSocket from "ws";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { startM3Servers, type M3Servers } from "./m3-servers";

/**
 * M3 exit criteria end to end against fakes: a fake Desktop daemon (Node WS client, real
 * Ed25519 handshake), fake vendor CLIs, and a fake Instabox API. Real workerd + Durable Objects.
 * No real Desktop, no real Instabox machine, no real `claude`/`codex`/`agy`, no paid API.
 */

const BOT = "chief-of-staff";
const ANTHROPIC_KEY = `sk-ant-e2e-${crypto.randomUUID()}`;
const INSTABOX_KEY = "ibk_e2e_0001";
let servers: M3Servers;
let api: ApiClient;
let socket: WebSocket;
let daemon: FakeDaemon;
let repo: string;
let bearer: string | null = null;
const frames: Array<{ type: string; name?: string; value?: Record<string, unknown> }> = [];

async function until<T>(fn: () => Promise<T | undefined | null | false>, timeoutMs = 20_000): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out\n${servers.logs().split("\n").slice(-30).join("\n")}`);
    await new Promise((r) => setTimeout(r, 150));
  }
}

function send(text: string): string {
  const runId = `run_${crypto.randomUUID()}`;
  socket.send(
    JSON.stringify({
      threadId: "main",
      runId,
      messages: [{ id: `msg_${runId}`, role: "user", content: text, parts: [{ type: "text", content: text }] }],
      tools: [],
      context: [],
      state: {},
      forwardedProps: {},
    }),
  );
  return runId;
}

/** HTTP status of a refused relay WebSocket upgrade (or 101 when accepted). */
function relayStatus(desktopId: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${servers.webUrl.replace(/^http/, "ws")}/api/desktops/${desktopId}/relay`);
    ws.on("unexpected-response", (_req, res) => {
      resolve(res.statusCode ?? 0);
      ws.terminate();
    });
    ws.on("open", () => {
      resolve(101);
      ws.close();
    });
    ws.on("error", (e) => reject(e));
  });
}

const ENDED = new Set(["succeeded", "failed", "cancelled", "timed_out"]);
async function ended(id: string, timeoutMs = 20_000): Promise<CodingRun> {
  return until(async () => {
    const { run } = await api.getCodingRun(BOT, id);
    return ENDED.has(run.status) ? run : undefined;
  }, timeoutMs);
}

beforeAll(async () => {
  servers = await startM3Servers({ instaboxKey: INSTABOX_KEY });
  api = createApiClient({
    baseUrl: servers.webUrl,
    auth: { kind: "bearer", getToken: () => bearer, onToken: (t) => void (bearer = t) },
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", servers.webUrl);
      return fetch(input, { ...init, headers });
    },
  });
  await api.signUpEmail({ name: "E2E", email: `m3-${crypto.randomUUID()}@example.test`, password: "password-e2e-1" });
  await api.setModelSlots({
    main: { model: { vendor: "openai", model: "duckbot-echo" }, effort: "medium" },
    background: null,
    backup: null,
  });
  await api.updatePolicy(BOT, { preset: "act-freely" });
  // BYOK key for Claude Code on the Desktop, bound to the Anthropic API host.
  await api.saveSecret({
    name: "ANTHROPIC_API_KEY",
    kind: "tool",
    vendor: null,
    binding: { host: "api.anthropic.com", header: "x-api-key", scheme: "" },
    value: ANTHROPIC_KEY,
  });
  await api.saveSecret({
    name: "OPENAI_API_KEY",
    kind: "tool",
    vendor: null,
    binding: { host: "api.openai.com", header: "authorization", scheme: "Bearer " },
    value: `sk-openai-e2e-${crypto.randomUUID()}`,
  });

  const { ticket } = await api.wsTicket(BOT);
  socket = new WebSocket(api.chatSocketUrl(BOT, ticket));
  socket.on("message", (data) => frames.push(JSON.parse((data as Buffer).toString("utf8")) as (typeof frames)[number]));
  await new Promise<void>((resolve, reject) => {
    socket.on("open", () => resolve());
    socket.on("error", reject);
  });

  repo = makeGitRepo(mkdtempSync(join(tmpdir(), "m3-e2e-repo-")));
  daemon = new FakeDaemon({
    folders: [{ path: repo, name: "app" }],
    childEnv: { FAKE_CLI_DELAY_MS: "20" },
    pingMs: 5000,
  });
});

afterAll(() => {
  daemon?.close();
  socket?.close();
  servers?.stop();
});

describe("M3 Desktop Pairing and relay", () => {
  it("pairs with a code, refuses a wrong code, and shows the Desktop online with read-only folders", async () => {
    const start = await daemon.startPairing(servers.webUrl);
    expect(start.code).toMatch(/^[23456789A-HJKMNP-Z]{8}$/);
    await expect(api.confirmDesktopPairing("ZZZZ-ZZZZ")).rejects.toMatchObject({ status: 400, code: "invalid_code" });
    const confirmed = await api.confirmDesktopPairing(`${start.code.slice(0, 4)}-${start.code.slice(4)}`);
    const desktopId = await daemon.pollPairing(servers.webUrl, start.pairingId);
    expect(confirmed.desktop.id).toBe(desktopId);
    // A code works once.
    await expect(api.confirmDesktopPairing(start.code)).rejects.toMatchObject({ status: 400 });

    await daemon.connect(servers.webUrl);
    const view = await until(async () => {
      const v = await api.getComputers();
      const d = v.desktops.find((x) => x.id === desktopId);
      return d?.presence === "online" && d.folders.length === 1 ? v : undefined;
    });
    expect(view.desktops[0]!.folders[0]!.path).toBe(repo);
    await expect(
      api.computerAction({ action: "desktop-folder", desktopId, folder: "/unapproved" }),
    ).rejects.toMatchObject({ status: 403 });
    await api.computerAction({ action: "desktop-folder", desktopId, folder: repo });
    expect((await api.getComputers()).desktops[0]?.defaultFolder).toBe(repo);
    expect(view.computer).toMatchObject({ hasKey: false, status: "none" });

    const detected = await api.detectDesktopAgents(desktopId);
    expect(detected.agents.find((a) => a.agent === "claude-code")).toMatchObject({
      installed: true,
      login: "signed_in",
    });
  });

  it("posts one Desk warning for each limit at its level, until the limit resets", async () => {
    const HOUR = 3_600_000;
    const reset = Date.now() + HOUR;
    const warnings = async () => (await api.listDesk({ type: "usage-warning" })).needsYou;
    const report = async (five: number, weekly: number, resetsAt = reset) => {
      daemon.event("usage.snapshot", {
        agent: "claude-code",
        source: "cli",
        limits: [
          { name: "5h", usedPercent: five, resetsAt },
          { name: "7d", usedPercent: weekly, resetsAt: reset + 24 * HOUR },
        ],
      });
      return until(async () =>
        (await api.getUsage()).codingAgents.snapshots.find(
          (s) => s.fiveHourPercent === Math.floor(five) && s.sevenDayPercent === weekly,
        ),
      );
    };
    // A new account warns at 20% left. `Off` for one limit does not change the other limit.
    expect(await api.getNotificationSettings()).toMatchObject({ fiveHourWarning: 20, weeklyWarning: 20 });
    expect(await api.updateNotificationSettings({ weeklyWarning: null })).toMatchObject({
      fiveHourWarning: 20,
      weeklyWarning: null,
      usageWarning: true,
    });
    await report(79.9, 90);
    const snapshot = await report(80, 91);
    // The Desk item comes after the check. An earlier wrong item would be the last in this list.
    const [note] = await until(async () => {
      const all = await warnings();
      return all.length > 0 && all;
    });
    expect(note).toMatchObject({ title: "Claude Code limit is low", body: "20% left of the 5-hour limit." });
    expect(note!.meta).toEqual({ source: "coding-agent", checkedAt: snapshot.checkedAt });
    await api.dismissDeskItem(note!.id);
    await api.updateNotificationSettings({ fiveHourWarning: 10 });
    await report(92, 92);

    await api.updateNotificationSettings({ weeklyWarning: 10 });
    await report(93, 93);
    await until(async () => (await warnings()).length > 0);
    expect((await warnings()).map((w) => w.body)).toEqual(["7% left of the weekly limit."]);
    // The 5-hour limit started again.
    await report(95, 94, Date.now() + 4 * HOUR);
    await until(async () => (await warnings()).length > 1);
    expect((await warnings()).map((w) => w.body).sort()).toEqual([
      "5% left of the 5-hour limit.",
      "7% left of the weekly limit.",
    ]);

    // An earlier app sends one switch.
    expect(await api.updateNotificationSettings({ usageWarning: true })).toMatchObject({ fiveHourWarning: 10 });
    expect(await api.updateNotificationSettings({ usageWarning: false })).toMatchObject({
      fiveHourWarning: null,
      weeklyWarning: null,
      usageWarning: false,
    });
  });

  it("refuses a relay socket for an unknown Desktop", async () => {
    expect(await relayStatus(`dsk_${"0".repeat(26)}`)).toBe(404);
  });
});

describe("M3 Coding Agents on a paired Desktop", () => {
  it("keeps each project scoped to its Bot and Computer", async () => {
    const desktopId = (await api.getComputers()).desktops[0]!.id;
    const on = { execution: "desktop" as const, desktopId };
    expect((await api.updateBotSettings(BOT, on)).workingFolder).toBeNull();
    await api.updateBotSettings(BOT, { ...on, workingFolder: repo });
    await api.updateBotSettings(BOT, { execution: "cloud", desktopId: null });
    expect((await api.updateBotSettings(BOT, on)).workingFolder).toBe(repo);
    await api.updateBotSettings(BOT, { workingFolder: null });
    await api.updateBotSettings(BOT, { execution: "cloud", desktopId: null });
    expect((await api.updateBotSettings(BOT, on)).workingFolder).toBeNull();
    await api.updateBotSettings(BOT, { execution: "cloud", desktopId: null });
  });

  it("uses Codex for direct chat with Desktop login", async () => {
    await api.updateBotSettings(BOT, { execution: "desktop", workingFolder: repo });
    await api.setBotBrain(BOT, { agent: "codex" });
    try {
      expect((await api.getBotSettings(BOT)).brain.agent).toBe("codex");
      const id = send("Check the project");
      await until(async () => (await api.listTurns(BOT)).find((t) => t.runId === id && t.status === "done"));
      const run = (await api.listCodingRuns(BOT)).runs.find((r) => r.turnRunId === id);
      expect(run).toMatchObject({
        agent: "codex",
        authSource: "local_login",
        executor: "desktop",
        status: "succeeded",
      });
      expect(daemon.sessionEnvNames.at(-1)).not.toContain("OPENAI_API_KEY");
      expect((await api.listMessages(BOT)).find((m) => m.runId === id && m.role === "assistant")?.parts).toContainEqual(
        expect.objectContaining({ type: "text", content: "Planning the change" }),
      );
    } finally {
      await api.setBotBrain(BOT, {});
      await api.updateBotSettings(BOT, { execution: "cloud", workingFolder: null });
    }
  });
  it("runs Codex on the computer of the Model Slot, and refuses a computer that is not in the account", async () => {
    // `Runs on` stays Duck Bot cloud.
    const desktopId = (await api.getComputers()).desktops[0]!.id;
    await expect(
      api.setBotBrain(BOT, { agent: "codex", agentComputer: `dsk_${"0".repeat(26)}` }),
    ).rejects.toMatchObject({ status: 409, message: expect.stringContaining("not in your account") });
    await api.setBotBrain(BOT, { agent: "codex", agentComputer: desktopId });
    await api.updateBotSettings(BOT, { projectFolder: { desktopId, folder: repo } });
    try {
      // An older app sends no computer.
      expect((await api.setBotBrain(BOT, { agent: "codex" })).brain.agentComputer).toBe(desktopId);
      const id = send("Check the project again");
      await until(async () => (await api.listTurns(BOT)).find((t) => t.runId === id && t.status === "done"));
      const run = (await api.listCodingRuns(BOT)).runs.find((r) => r.turnRunId === id);
      expect(run).toMatchObject({ agent: "codex", executor: "desktop", desktopId, status: "succeeded" });
      expect((await api.getBotSettings(BOT)).execution).toBe("cloud");
    } finally {
      await api.setBotBrain(BOT, {});
    }
  });
  it("uses the explicit Desktop Claude login without sending a Vault key", async () => {
    await api.updateBotSettings(BOT, { execution: "desktop", workingFolder: repo });
    await api.setBotBrain(BOT, {
      agent: "claude-code",
      claude: { model: "sonnet", effort: "medium", desktopAuth: "local_login" },
    });
    try {
      const id = send("Check the change");
      await until(async () => (await api.listTurns(BOT)).find((t) => t.runId === id && t.status === "done"));
      const run = (await api.listCodingRuns(BOT)).runs.find((r) => r.turnRunId === id);
      expect(run).toMatchObject({
        agent: "claude-code",
        executor: "desktop",
        authSource: "local_login",
        status: "succeeded",
      });
      expect(daemon.sessionEnvNames.at(-1)).not.toContain("ANTHROPIC_API_KEY");
      expect(daemon.sessionOptions.at(-1)).toEqual({ model: "sonnet", effort: "medium" });
    } finally {
      await api.setBotBrain(BOT, {});
      await api.updateBotSettings(BOT, { execution: "cloud", workingFolder: null });
    }
  });

  it("inherits global Claude Code for chat with live output on the Thread WS and outputs a branch", async () => {
    const before = frames.length;
    const previous = await api.getModelSlots();
    await api.setModelSlots({ ...previous, agent: "claude-code", claude: { model: "opus", effort: "high" } });
    await api.updateBotSettings(BOT, { execution: "desktop", workingFolder: repo });
    const turn = send("Add a fake file [leak]");
    const runFrame = await until(async () =>
      frames
        .slice(before)
        .find(
          (f) => f.name === "duckbot.coding-run" && ENDED.has(String((f.value?.run as CodingRun | undefined)?.status)),
        ),
    );
    const run = runFrame.value!.run as CodingRun;
    expect(run).toMatchObject({
      status: "succeeded",
      executor: "desktop",
      authSource: "api_key",
      agent: "claude-code",
      branch: expect.stringMatching(/^duckbot\/task_/),
    });
    expect(run.commit).toMatch(/^[0-9a-f]{6,}$/);
    expect(run.worktree).toContain(run.id);
    expect(readFileSync(join(run.worktree!, "DUCKBOT_FAKE.md"), "utf8")).toContain("Add a fake file");

    const output = frames.slice(before).filter((f) => f.name === "duckbot.coding-output" && f.value?.runId === run.id);
    expect(output.length).toBeGreaterThan(2);
    // The key reached the Coding Agent only as per-Run env on the Desktop. Never on a Surface.
    expect(daemon.sessionEnvNames.at(-1)).toContain("ANTHROPIC_API_KEY");
    expect(daemon.sessionOptions.at(-1)).toEqual({ model: "opus", effort: "high" });
    await until(async () => (await api.listTurns(BOT)).find((t) => t.runId === turn && t.status === "done"));
    await api.setModelSlots(previous);
    await api.updateBotSettings(BOT, { execution: "cloud", workingFolder: null });
    expect(JSON.stringify(frames)).not.toContain(ANTHROPIC_KEY);
    expect(JSON.stringify(await api.getCodingRun(BOT, run.id))).not.toContain(ANTHROPIC_KEY);
    expect(JSON.stringify(await api.listMessages(BOT))).not.toContain(ANTHROPIC_KEY);
    expect(servers.logs()).not.toContain(ANTHROPIC_KEY);
  });

  it("shows the full command, computer, folder, branch and account on the Approval of a Coding Agent", async () => {
    const { id } = (await api.getComputers()).desktops[0]!;
    await api.editComputer({ kind: "desktop", id, name: "Studio", color: "pink" });
    const run = await api.startCodingRun(BOT, { projectDir: repo, agent: "claude-code", prompt: "Try [ask] [long]" });
    expect(run).toMatchObject({ computerName: "Studio", folder: repo });
    const approval = await until(async () => (await api.listApprovals(BOT)).find((a) => a.runId === run.id));
    const card = codingApproval(approval)!;
    expect(card).toMatchObject({
      kind: "command",
      complete: true,
      place: {
        agent: "claude-code",
        computer: "Studio",
        folder: repo,
        actionFolder: null,
        branch: { kind: "name", name: run.branch },
        account: "api_key",
      },
    });
    expect(card.text!.length).toBeGreaterThan(6000);
    expect(card.text!.endsWith("echo the-end")).toBe(true);
    expect(JSON.stringify(approval)).not.toContain(ANTHROPIC_KEY);
    await api.resolveApproval(BOT, approval.id, { approved: true });
    expect((await ended(run.id)).status).toBe("succeeded");
  });

  it("Stop ends a Run within 5 seconds", async () => {
    const run = await api.startCodingRun(BOT, { projectDir: repo, agent: "codex", prompt: "Long job [slow]" });
    expect(run.executor).toBe("desktop");
    await until(async () => ((await api.getCodingRun(BOT, run.id)).output.length > 1 ? true : undefined));
    const started = Date.now();
    expect((await api.stopCodingRun(BOT, run.id)).stopped).toBe(true);
    expect((await ended(run.id, 6000)).status).toBe("cancelled");
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("the kill switch (Pause all) stops every active Run within 5 seconds", async () => {
    const a = await api.startCodingRun(BOT, { projectDir: repo, agent: "claude-code", prompt: "A [slow]" });
    const b = await api.startCodingRun(BOT, { projectDir: repo, agent: "codex", prompt: "B [slow]" });
    await until(async () => ((await api.getCodingRun(BOT, b.id)).output.length > 1 ? true : undefined));
    const started = Date.now();
    const { stopped, computersNotAnswered, botsNotAnswered } = await api.pauseAll();
    expect([computersNotAnswered, botsNotAnswered]).toEqual([[], []]);
    expect(stopped).toBeGreaterThanOrEqual(2);
    const [ra, rb] = await Promise.all([ended(a.id, 6000), ended(b.id, 6000)]);
    expect(Date.now() - started).toBeLessThan(5000);
    expect([ra.status, rb.status]).toEqual(["cancelled", "cancelled"]);
  });

  it("a KV `blocked` flag stops new Runs without a deploy", async () => {
    const put = (blocked: boolean) =>
      fetch(`${servers.webUrl}/api/dev/vendor-policy/claude-code`, {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          origin: servers.webUrl,
          authorization: `Bearer ${bearer ?? ""}`,
        },
        body: JSON.stringify({ blocked }),
      });
    expect((await put(true)).status).toBe(200);
    await expect(
      api.startCodingRun(BOT, { projectDir: repo, agent: "claude-code", prompt: "x" }),
    ).rejects.toMatchObject({ status: 409 });
    expect((await put(false)).status).toBe(200);
    const run = await api.startCodingRun(BOT, { projectDir: repo, agent: "claude-code", prompt: "Allowed again" });
    expect((await ended(run.id)).status).toBe("succeeded");
  });
});

describe("M3 Computer (Instabox, BYOK) fallback", () => {
  it("creates the Computer and runs on it when the Desktop is offline", async () => {
    await expect(api.computerAction("create")).rejects.toMatchObject({ status: 409 });
    await api.saveSecret({
      name: "INSTABOX_API_KEY",
      kind: "tool",
      vendor: null,
      binding: { host: new URL(servers.instaboxUrl).host, header: "x-api-key", scheme: "" },
      value: INSTABOX_KEY,
    });
    const created = await api.computerAction("create");
    expect(created).toMatchObject({ hasKey: true, status: "running" });
    expect(servers.instabox.state.creates.at(-1)).toMatchObject({ autoSuspendAfterSeconds: 1800 });

    await api.saveSecret({
      name: "INSTABOX_API_KEY_SECOND",
      kind: "instabox-key",
      vendor: null,
      binding: { host: new URL(servers.instaboxUrl).host, header: "x-api-key", scheme: "" },
      value: INSTABOX_KEY,
    });
    const second = await api.computerAction({ action: "create", account: "SECOND" });
    await api.computerAction({
      action: "folder",
      account: "SECOND",
      folder: "projects/sample",
      computerId: second.computer!.id,
      folderRevision: second.folderRevision!,
      folderId: second.folders![0]!.id,
      previous: "work",
    });
    const boxes = (await api.getComputers()).sandboxes!;
    expect(boxes.map((b) => [b.account, b.folder])).toEqual([
      ["PRIMARY", "work"],
      ["SECOND", "projects/sample"],
    ]);
    expect(boxes[0]!.computer!.id).not.toBe(boxes[1]!.computer!.id);
    const paused = await api.computerAction("pause");
    expect(paused.status).toBe("paused");

    const limits = (await api.getUsage()).codingAgents;
    expect(limits.snapshots).toMatchObject([{ agent: "claude-code", fiveHourPercent: 95, sevenDayPercent: 94 }]);
    daemon.close();
    await until(async () => {
      const v = await api.getComputers();
      return v.desktops.every((d) => d.presence !== "online") ? true : undefined;
    });
    // Usage keeps the last limits and their check time.
    expect((await api.getUsage()).codingAgents).toEqual(limits);

    await api.updateBotSettings(BOT, { execution: "desktop", workingFolder: repo });
    await api.setBotBrain(BOT, {
      agent: "codex",
      backup: { model: { vendor: "openai", model: "duckbot-echo" }, effort: "medium" },
    });
    try {
      const fallback = send("/identity");
      const turn = await until(async () =>
        (await api.listTurns(BOT)).find((t) => t.runId === fallback && t.status === "done"),
      );
      // The Top Bar shows this Model.
      expect(standInModel(turn.steps)).toMatchObject({ slot: "backup", model: "duckbot-echo", instead: "codex" });
      const messages = JSON.stringify((await api.listMessages(BOT)).filter((m) => m.runId === fallback));
      expect(messages).toContain("backup");
      expect((await api.listCodingRuns(BOT)).runs.some((r) => r.turnRunId === fallback)).toBe(false);
    } finally {
      await api.setBotBrain(BOT, {});
      await api.updateBotSettings(BOT, { execution: "cloud", workingFolder: null });
    }
    const run = await api.startCodingRun(BOT, { agent: "claude-code", prompt: "Nightly cleanup" });
    // The new Run names the cloud Computer. The old Runs keep the name of the Desktop.
    const cloud = (await api.getComputers()).sandboxes!.find((b) => b.account === "PRIMARY")!.computer!;
    expect(run).toMatchObject({ executor: "computer", authSource: "instabox_secret", computerName: cloud.name });
    expect((await api.listCodingRuns(BOT)).runs.find((r) => r.executor === "desktop")?.computerName).toBe("Studio");
    const done = await ended(run.id, 30_000);
    expect(done.status).toBe("succeeded");
    expect(done.branch).toBe(`duckbot/${run.id}`);
    expect(done.commit).toMatch(/^[0-9a-f]{6,}$/);
    // Woken from pause for the Run. Placeholders only: no Secret value reached the Computer.
    expect((await api.getComputers()).computer.status).toBe("running");
    expect(servers.instabox.state.execEnvNames.flat()).not.toContain("ANTHROPIC_API_KEY");
    expect(servers.logs()).not.toContain(INSTABOX_KEY);
  });

  it("links a paused Computer by name without creating or waking a machine", async () => {
    const existing = [...servers.instabox.state.machines.values()][0]!;
    servers.instabox.setState(existing.id, "suspended");
    const count = servers.instabox.state.creates.length;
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
    await other.signUpEmail({
      name: "Link",
      email: `link-${crypto.randomUUID()}@example.test`,
      password: "password-e2e-1",
    });
    await other.saveSecret({
      name: "INSTABOX_API_KEY",
      kind: "instabox-key",
      vendor: null,
      binding: { host: new URL(servers.instaboxUrl).host, header: "x-api-key", scheme: "" },
      value: INSTABOX_KEY,
    });
    await expect(other.computerAction({ action: "attach", machine: "missing" })).rejects.toMatchObject({ status: 409 });
    expect(await other.computerAction({ action: "attach", machine: existing.name })).toMatchObject({
      status: "paused",
      computer: { name: existing.name },
    });
    expect((await other.getComputers(true)).computer.status).toBe("paused");
    expect(servers.instabox.state.creates).toHaveLength(count);
    await expect(other.computerAction({ action: "attach", machine: existing.id })).rejects.toMatchObject({
      status: 409,
    });
  });

  it("unpair closes the relay socket and refuses a reconnect", async () => {
    const desktops = (await api.listDesktops()).desktops;
    const id = desktops[0]!.id;
    await api.revokeDesktop(id);
    expect((await api.listDesktops()).desktops.find((d) => d.id === id)).toBeUndefined();
    expect(await relayStatus(id)).toBe(403);
    // The Desktop still has its device key, and the server does not accept it.
    await expect(daemon.connect(servers.webUrl)).rejects.toThrow();
    await expect(
      api.startCodingRun(BOT, { projectDir: repo, agent: "codex", prompt: "x", executor: "desktop", desktopId: id }),
    ).rejects.toMatchObject({ status: expect.any(Number) as number });
    // A second request, for example after a lost answer, is not an error.
    await expect(api.revokeDesktop(id)).resolves.toMatchObject({ ok: true });
    expect((await api.getComputers()).desktops.some((d) => d.id === id)).toBe(false);
  });

  it("counts each wrong Pairing code one time, and then gives the wait time", async () => {
    const answers: ApiError[] = [];
    // An earlier test in this file can have used some of the five tries.
    while (answers.length < 6 && answers.at(-1)?.code !== "rate_limited") {
      await api.confirmDesktopPairing("ZZZZ-ZZZZ").catch((e: ApiError) => answers.push(e));
    }
    const limited = answers.pop()!;
    expect(limited).toMatchObject({ status: 429, code: "rate_limited" });
    expect(answers.map((e) => e.code)).toEqual(answers.map(() => "invalid_code"));
    const wait = limited.details.retryAfterSeconds!;
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(600);
  });
});
