import { mkdtempSync, readFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  BotSettings,
  DEFAULT_VENDOR_POLICIES,
  NEW_BOT_POLICY,
  claudeCommand,
  codexCommand,
  codingApproval,
  fakeClock,
  presetPolicy,
  vendorPolicyKvKey,
  type AgentCommand,
  type CodingRun,
  type Policy,
  type PutDeskItemInput,
} from "@duckbot/domain";
import * as schema from "@duckbot/db/bot-agent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.setConfig({ testTimeout: 30_000 });
import { ComputerExecutor } from "../computer/computer-executor";
import { InstaboxClient } from "../computer/instabox";
import { MemoryStore } from "../memory/memory-store";
import { SqliteMemoryIndex } from "../memory/vector-index";
import { ApprovalStore } from "../permissions/approval-store";
import { Proactivity } from "../proactivity/engine";
import {
  RelayCore,
  verifyEd25519,
  randomNonce,
  type RelaySocket,
  type RelaySocketAttachment,
} from "../relay/relay-core";
import { fakeDoStorage, testDoDb } from "../testing/do-sqlite";
import {
  createFakeInstabox,
  FAKE_CLI_DIR,
  FakeDaemon,
  makeGitRepo,
  type FakeDaemonOptions,
  type FakeInstabox,
} from "../testing/m3";
import { CodingRunManager, insideAllowedFolder, type CodingDeps, type RelayPort } from "./manager";
import { parseVendorLine, vendorCommand } from "./vendors";

/**
 * M3 exit criteria against fakes (no real Desktop, no real Instabox, no real vendor CLI):
 * Pairing and device auth, Claude Code as a tool on a paired Desktop with live output, a
 * permission prompt as a Duck Bot Approval, Stop, the kill switch within 5 s, the KV `blocked`
 * flag, Desktop offline -> Computer fallback, Missed Run + Catch-up, and the Secret audit.
 */

const SECRET = "sk-ant-api03-SECRETVALUE-do-not-leak-1234";

function fakeKv() {
  const store = new Map<string, string>();
  return {
    store,
    kv: {
      get: async (key: string, type?: string) => {
        const v = store.get(key);
        if (v === undefined) return null;
        return type === "json" ? JSON.parse(v) : v;
      },
      put: async (key: string, value: string) => void store.set(key, value),
      delete: async (key: string) => void store.delete(key),
    } as unknown as KVNamespace,
  };
}

class MemSocket implements RelaySocket {
  att: RelaySocketAttachment | null = null;
  open = true;
  constructor(
    private readonly toDaemon: (text: string) => Promise<void>,
    private readonly onClosed: (s: MemSocket, code: number, reason: string) => void,
  ) {}
  send(text: string) {
    if (!this.open) throw new Error("closed");
    queueMicrotask(() => void this.toDaemon(text));
  }
  close(code: number, reason: string) {
    if (!this.open) return;
    this.open = false;
    this.onClosed(this, code, reason);
  }
  attachment() {
    return this.att;
  }
  setAttachment(v: RelaySocketAttachment) {
    this.att = v;
  }
}

async function until<T>(fn: () => T | undefined | null | false, timeoutMs = 10_000): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
}

function setup(
  options: {
    vault?: () => Promise<string[]>;
    computer?: boolean;
    wake?: Promise<void>;
    policy?: Policy;
    allow?: boolean;
  } = {},
) {
  const sockets: MemSocket[] = [];
  const delivered: unknown[] = [];
  const usage: unknown[] = [];
  const online: string[][] = [];
  const devices: Array<{ id: string; name?: string; platform?: string }> = [];
  const events: Array<{ event: string; value: Record<string, unknown> }> = [];
  const { kv, store } = fakeKv();
  let manager!: CodingRunManager;
  let lastPing: number | null = null;
  let later = 0;
  let beforeVerified: (() => Promise<unknown>) | undefined;

  const relay = new RelayCore({
    sql: fakeDoStorage().sql,
    sockets: () => sockets.filter((s) => s.open),
    lastPing: () => lastPing,
    now: () => Date.now() + later,
    deliverToBot: async (_bot, event) => {
      delivered.push(event);
      await manager.onRelayEvent(event);
    },
    recordUsage: async (s) => void usage.push(s),
    onDesktopOnline: async (bots) => void online.push(bots),
    saveDevice: async (id, name, platform) => void devices.push({ id, name, platform }),
    verify: async (...args) => {
      const ok = await verifyEd25519(...args);
      await beforeVerified?.();
      return ok;
    },
    randomNonce,
  });

  async function connect(daemon: FakeDaemon) {
    let socket!: MemSocket;
    const handler = daemon.attach({
      send: (text) => queueMicrotask(() => void relay.onMessage(socket, text)),
      close: () => socket.close(1000, "bye"),
    });
    socket = new MemSocket(handler, (s, code, reason) => {
      daemon.closes.push({ code, reason });
      void relay.onClose(s);
    });
    sockets.push(socket);
    const hello = daemon.waitHello();
    relay.onOpen(socket, daemon.desktopId!);
    await hello;
    return socket;
  }

  async function pair(daemon: FakeDaemon) {
    await daemon.generateKey();
    daemon.desktopId = `dsk_${"a".repeat(20)}${Math.random().toString(36).slice(2, 8).padEnd(6, "x")}`;
    relay.registerDevice({
      desktopId: daemon.desktopId,
      publicKey: daemon.publicKey,
      name: "MacBook Pro",
      platform: daemon.pairingBody().platform,
      appVersion: "0.3.0",
    });
    return daemon.desktopId;
  }

  const relayPort: RelayPort = {
    pickDesktop: async () => relay.pickDesktop(),
    getDesktop: async (id) => relay.getDesktop(id),
    listDesktops: async () => relay.listDesktops(),
    startSession: (bot, id, payload) => relay.startSession(bot, id, payload),
    sessionInput: (id, payload) => relay.sessionInput(id, payload),
    cancelRun: (runId, reason) => relay.cancelRun(runId, reason),
    cancelAll: (bot, reason) => relay.cancelAll(bot, reason),
  };

  const db = testDoDb(schema, schema.migrations);
  const approvals = new ApprovalStore(db as never, "bot_1");
  let instabox: FakeInstabox | null = null;
  let machineId: string | null = null;
  let computerChecks = 0;
  let computerOn = options.computer ?? false;
  let computerName = "Cloud box";
  const approvalsSeen: string[] = [];
  const review = vi.fn<CodingDeps["review"]>(async () => options.allow ?? false);
  const policy = options.policy ?? presetPolicy("ask-for-changes");

  const deps: CodingDeps = {
    db,
    botId: "bot_1",
    botName: "user_1:bot_1",
    kv,
    now: () => Date.now(),
    approvals: () => approvals,
    policy: () => policy,
    review,
    agentEnabled: async () => true,
    claimAgent: async () => true,
    relay: async () => relayPort,
    computer: {
      available: async () => computerOn,
      describe: async () => (computerOn ? { computerId: "cmp_1", name: computerName, folder: "work" } : null),
      executor: async () => {
        computerChecks++;
        await options.wake;
        if (!computerOn) return null;
        instabox ??= createFakeInstabox({ apiKey: "ibk_test", extraEnv: { FAKE_CLI_DELAY_MS: "10" } });
        const client = new InstaboxClient({
          apiKey: "ibk_test",
          baseUrl: "http://instabox.test",
          fetch: instabox.fetch,
        });
        if (!machineId)
          machineId = (await client.createMachine({ name: "duckbot-test", autoSuspendAfterSeconds: 1800 })).machineId;
        return {
          computerId: "cmp_1",
          name: computerName,
          folder: "work",
          executor: new ComputerExecutor({ client, machineId, botId: "bot_1", sink: manager, pollMs: 40 }),
        };
      },
    },
    redactionValues: options.vault ?? (async () => ["vault-test-canary"]),
    secretValue: async (name, url) => {
      expect(
        (name === "ANTHROPIC_API_KEY" && url === "https://api.anthropic.com/") ||
          (name === "OPENAI_API_KEY" && url === "https://api.openai.com/"),
      ).toBe(true);
      return SECRET;
    },
    computerEnv: async () => ({ env: {}, authSource: "instabox_secret" }),
    workingFolder: () => relay.listDesktops()[0]?.folders[0]?.path ?? null,
    broadcast: (event, value) => events.push({ event, value: value as Record<string, unknown> }),
    onApproval: async (a) => void approvalsSeen.push(a.id),
  };
  manager = new CodingRunManager(deps);

  return {
    relay,
    manager,
    db,
    approvals,
    approvalsSeen,
    review,
    events,
    delivered,
    usage,
    online,
    devices,
    kvStore: store,
    connect,
    pair,
    sockets,
    /** The last ping was now, and the connection stays silent for this time. */
    silentFor: (ms: number) => {
      lastPing = Date.now();
      later = ms;
      return lastPing;
    },
    renameComputer: (name: string) => (computerName = name),
    /** Runs one time, after a correct signature and before the relay continues. */
    duringVerify: (fn: () => Promise<unknown>) => (beforeVerified = fn),
    setComputer: (on: boolean) => (computerOn = on),
    restartManager: () => (manager = new CodingRunManager(deps)),
    instabox: () => instabox,
    computerChecks: () => computerChecks,
  };
}

const daemons: FakeDaemon[] = [];
function newDaemon(folder: string) {
  const d = new FakeDaemon({
    folders: [{ path: folder, name: "app" }],
    childEnv: { FAKE_CLI_DELAY_MS: "10" },
  });
  daemons.push(d);
  return d;
}

let logs: string[] = [];
beforeEach(() => {
  logs = [];
  for (const level of ["info", "warn", "error", "log"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void logs.push(args.map(String).join(" ")));
  }
});
afterEach(() => {
  for (const d of daemons.splice(0)) d.close();
  vi.restoreAllMocks();
});

function repo(): string {
  return makeGitRepo(mkdtempSync(join(tmpdir(), "m3-repo-")));
}

describe("M3 Bridge: Pairing and device auth", () => {
  it("sends only an ID and kind to both live Desktops of this User", async () => {
    const owner = setup();
    const other = setup();
    async function subscribe(t: typeof owner, session: string) {
      const d = new FakeDaemon({});
      daemons.push(d);
      await t.pair(d);
      const socket = await t.connect(d);
      const key = socket.attachment()!.deskConnection!;
      expect(key).toBeTruthy();
      expect(t.relay.watchDesk(key, session)).toBe(true);
      if (t === owner) expect(other.relay.watchDesk(key, session)).toBe(false);
      return vi.spyOn(socket, "send");
    }
    const a = await subscribe(owner, "a");
    const b = await subscribe(owner, "b");
    const c = await subscribe(other, "c");
    expect(owner.relay.deskSessions().sort()).toEqual(["a", "b"]);
    owner.relay.sendDesk("desk_1", "approval");
    for (const send of [a, b]) {
      expect(JSON.parse(send.mock.calls.at(-1)![0])).toEqual({
        v: expect.any(Number),
        kind: "desk",
        deskItemId: "desk_1",
        itemKind: "approval",
      });
    }
    expect(c).not.toHaveBeenCalled();
    owner.silentFor(120_000);
    expect(owner.relay.deskSessions()).toEqual([]);
  });

  it.each(["linux", "windows", "macos"] as const)(
    "repairs the platform and replaces capabilities on reconnect (%s)",
    async (platform) => {
      const t = setup();
      const options: FakeDaemonOptions = {
        protocol: 2,
        platform,
        capabilities: { screenInput: true, runOutput: true },
      };
      const d = new FakeDaemon(options);
      daemons.push(d);
      expect(d.pairingBody().platform).toBe(platform);
      const id = await t.pair(d);
      expect(t.relay.getDesktop(id)?.platform).toBe(platform);
      options.platform = platform === "macos" ? "linux" : "macos";
      await t.connect(d);
      expect(t.relay.getDesktop(id)?.platform).toBe(options.platform);
      options.platform = platform;
      await t.connect(d);
      expect(t.relay.getDesktop(id)).toMatchObject({ platform, capabilities: options.capabilities });
      expect(t.devices).toContainEqual({ id, name: "MacBook Pro", platform });
      options.protocol = 1;
      await t.connect(d);
      expect(t.relay.getDesktop(id)?.protocol).toBe(1);
      expect(t.relay.getDesktop(id)?.capabilities).toBeUndefined();
      options.protocol = 2;
      options.capabilities = undefined;
      options.platform = undefined;
      await t.connect(d);
      expect(t.relay.getDesktop(id)?.platform).toBe(platform);
      expect(t.relay.getDesktop(id)?.capabilities).toBeUndefined();
    },
  );

  it("refuses removal while a Run starts and keeps a removal during authentication", async () => {
    const t = setup();
    const path = repo();
    const d = new FakeDaemon({ protocol: 2, folders: [{ path, name: "app" }] });
    daemons.push(d);
    const id = await t.pair(d);
    await t.connect(d);
    await until(() => t.relay.getDesktop(id)?.canRemoveFolder);
    const start = t.relay.startSession("bot", id, { runId: "run_race", projectDir: path + "/child" });
    expect(t.relay.removeFolder(id, path, 0)).toBe(false);
    await expect(start).resolves.toMatchObject({ ok: false, error: { code: "agent_not_installed" } });
    t.duringVerify(async () => expect(t.relay.removeFolder(id, path, 0)).toBe(true));
    await t.connect(d);
    await until(() => d.folders.length === 0);
    expect(t.relay.getDesktop(id)?.folders).toEqual([]);
  });

  it("keeps a request offline and consumes only a current answer from that Desktop", async () => {
    const t = setup();
    const d = new FakeDaemon({ protocol: 2 });
    const other = new FakeDaemon({ protocol: 2 });
    daemons.push(d, other);
    const id = await t.pair(d);
    await t.pair(other);
    await t.connect(other);
    const socket = await t.connect(d);
    await until(() => t.relay.getDesktop(id)?.canRequestFolder);
    socket.close(1000, "offline");
    const ask = { action: "request" as const, path: "/project", surface: "mobile" as const };
    expect(t.relay.changeFolder(id, ask)).toBe(true);
    const request = t.relay.getDesktop(id)!.folderRequest!;
    expect(t.relay.getDesktop(id)?.folders).toEqual([]);
    await t.connect(d);
    await until(() => d.received.some((f) => f.name === "folders.request"));
    const answer = { id: request.id, allow: true };
    other.event("folders.answer", answer);
    await Promise.resolve();
    expect(t.relay.getDesktop(id)?.folderRequest?.id).toBe(request.id);
    t.silentFor(86_400_000);
    d.event("folders.answer", answer);
    await Promise.resolve();
    expect(t.relay.getDesktop(id)?.folderRequest?.expired).toBe(true);
    expect(t.relay.changeFolder(id, ask)).toBe(true);
    const fresh = t.relay.getDesktop(id)!.folderRequest!;
    expect(fresh.id).not.toBe(request.id);
    d.event("folders.answer", answer);
    d.event("folders.answer", { id: fresh.id, allow: true });
    d.event("folders.answer", { id: fresh.id, allow: true });
    await until(() => !t.relay.getDesktop(id)?.folderRequest);
    await Promise.resolve();
    expect(d.received.filter((f) => (f.payload as { action?: string })?.action === "commit")).toHaveLength(1);
  });

  it("blocks offline access and reconciles a removal on reconnect", async () => {
    const t = setup();
    const path = repo();
    const d = new FakeDaemon({ protocol: 2, folders: [{ path, name: "app" }] });
    daemons.push(d);
    const id = await t.pair(d);
    const socket = await t.connect(d);
    await until(() => t.relay.getDesktop(id)?.folders.length);
    socket.close(1000, "bye");
    expect(t.relay.removeFolder(id, path, 0)).toBe(true);
    expect(t.relay.getDesktop(id)?.folders).toEqual([]);
    expect(await t.relay.startSession("bot", id, { runId: "run_new", projectDir: path })).toMatchObject({
      ok: false,
      error: { code: "folder_not_allowed" },
    });
    await t.connect(d);
    await until(() => d.folders.length === 0);
    expect(t.relay.getDesktop(id)?.folders).toEqual([]);
  });

  it("accepts a correctly signed hello, lists folders read-only, and shows presence", async () => {
    const t = setup();
    const folder = repo();
    const d = newDaemon(folder);
    const id = await t.pair(d);
    expect(t.relay.getDesktop(id)?.presence).toBe("offline");
    await t.connect(d);
    await until(() => t.relay.getDesktop(id)?.folders.length === 1);
    const view = t.relay.getDesktop(id)!;
    expect(view.presence).toBe("online");
    expect(view.folders[0]!.path).toBe(folder);
    expect(t.devices).toEqual([{ id, name: "MacBook Pro" }]);
    d.presence("asleep");
    await until(() => t.relay.getDesktop(id)?.presence === "asleep");
    d.presence("online");
    await until(() => t.relay.getDesktop(id)?.presence === "online");
    // New Desktops start at `No access`.
    const empty = new FakeDaemon({ folders: [] });
    daemons.push(empty);
    const id2 = await t.pair(empty);
    await t.connect(empty);
    await until(() => t.relay.getDesktop(id2)?.foldersUpdatedAt !== null);
    expect(t.relay.getDesktop(id2)!.folders).toEqual([]);
  });

  it("closes a forged signature with 4401 and a revoked Desktop with 4403", async () => {
    const t = setup();
    const d = newDaemon(repo());
    await t.pair(d);
    d.forgeSignature = true;
    const p = t.connect(d).catch(() => "rejected");
    await until(() => d.closes.length > 0);
    expect(d.closes[0]!.code).toBe(4401);
    void p;

    const ok = newDaemon(repo());
    const id = await t.pair(ok);
    await t.connect(ok);
    expect(await t.relay.revoke(id)).toBe(true);
    await until(() => ok.closes.length > 0);
    expect(ok.closes[0]!.code).toBe(4403);
    expect(ok.received.some((f) => f.kind === "revoked")).toBe(true);
    expect(t.relay.isRevoked(id)).toBe(true);
    expect(t.relay.listDesktops().find((x) => x.id === id)).toBeUndefined();
  });

  it("Remove ends the access: no connection, command, or report with the old device key", async () => {
    const t = setup();
    const d = newDaemon(repo());
    const id = await t.pair(d);
    const socket = await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    const run = await t.manager.start({
      kind: "coding-agent",
      agent: "claude-code",
      prompt: "A [slow]",
      mode: "interactive",
    });
    expect(await t.relay.revoke(id)).toBe(true);
    expect((await t.manager.waitFor(run.id)).status).toBe("cancelled");
    expect(await t.relay.command(id, "agents.detect", {})).toMatchObject({ ok: false, error: { code: "offline" } });
    await expect(
      t.manager.start({ kind: "coding-agent", agent: "codex", prompt: "B", mode: "interactive" }),
    ).rejects.toThrow();
    // A frame that was on its way on the old socket changes nothing.
    socket.open = true;
    const usage = { agent: "codex", source: "cli", limits: [{ name: "5h", usedPercent: 1, resetsAt: 1 }] };
    await t.relay.onMessage(
      socket,
      JSON.stringify({ v: 1, kind: "event", name: "usage.snapshot", at: 1, payload: usage }),
    );
    expect(t.usage).toEqual([]);
    // The same key signs a new challenge correctly, and the relay still refuses it.
    d.closes.length = 0;
    void t.connect(d).catch(() => undefined);
    await until(() => d.closes.length > 0);
    expect(d.closes[0]!.code).toBe(4403);
    expect(t.relay.presenceOf(id)).toBe("offline");
  });

  it("refuses a Desktop that the User removes during the signature check", async () => {
    const t = setup();
    const d = newDaemon(repo());
    const id = await t.pair(d);
    t.duringVerify(() => t.relay.revoke(id));
    void t.connect(d).catch(() => undefined);
    await until(() => d.closes.length > 0);
    expect(d.closes[0]!.code).toBe(4403);
    expect(t.relay.presenceOf(id)).toBe("offline");
  });

  it("counts 5 Pairing tries in 10 minutes, and says how long to wait", () => {
    let now = 1_000_000;
    const relay = new RelayCore({ sql: fakeDoStorage().sql, now: () => now } as never);
    const expired = relay.startPairingTry();
    if (expired.ok) relay.forgetPairingTry(expired.id);
    for (let i = 0; i < 5; i++) {
      expect(relay.startPairingTry().ok).toBe(true);
      now += 60_000;
    }
    expect(relay.startPairingTry()).toEqual({ ok: false, waitMs: 5 * 60_000 });
    now += 5 * 60_000;
    expect(relay.startPairingTry().ok).toBe(true);
    expect(relay.startPairingTry()).toEqual({ ok: false, waitMs: 60_000 });
  });

  it("rejects unknown commands on the daemon side and keeps the closed list", async () => {
    const t = setup();
    const d = newDaemon(repo());
    const id = await t.pair(d);
    await t.connect(d);
    const r = await t.relay.command(id, "shell.exec" as never, {});
    expect(r).toMatchObject({ ok: false, error: { code: "unknown_command" } });
  });

  it("stores usage snapshots from official interfaces (numbers only)", async () => {
    const t = setup();
    const d = newDaemon(repo());
    await t.pair(d);
    await t.connect(d);
    d.usage("claude-code", 42, 10);
    await until(() => t.usage.length > 0);
    expect(t.usage[0]).toMatchObject({ agent: "claude-code", fiveHourPercent: 42, sevenDayPercent: 10 });
  });
});

describe("M3 Coding Agents on a paired Desktop", () => {
  it("runs Claude Code as a tool with live output, a forwarded permission prompt, and a branch", async () => {
    const t = setup();
    const folder = repo();
    const d = newDaemon(folder);
    await t.pair(d);
    await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);

    const run = await t.manager.start({
      kind: "coding-agent",
      agent: "claude-code",
      prompt: "Add a fake file [ask] [leak]",
      mode: "interactive",
      threadId: "main",
      turnRunId: "run_turn1",
    });
    expect(run).toMatchObject({ executor: "desktop", authSource: "api_key", status: "running", projectDir: folder });
    expect(run.branch).toBe(`duckbot/${run.id}`);

    // Permission prompt -> Duck Bot Approval (Action Class execute, one call).
    await until(() => t.approvalsSeen.length === 1);
    const approval = t.approvals.get(t.approvalsSeen[0]!)!;
    expect(approval).toMatchObject({
      toolName: "coding_agent",
      actionClass: "execute",
      status: "pending",
      runId: run.id,
    });
    expect(t.manager.get(run.id)!.status).toBe("waiting");
    await t.approvals.resolve(approval.id, true);
    await t.manager.onApprovalResolved(approval.id, "approved");

    const done = await t.manager.waitFor(run.id);
    expect(done.status).toBe("succeeded");
    expect(done.commit).toMatch(/^[0-9a-f]{6,}$/);
    expect(done.worktree).toContain(run.id);
    expect(readFileSync(join(done.worktree!, "DUCKBOT_FAKE.md"), "utf8")).toContain("Add a fake file");

    // Live output reached Surfaces in order, redacted.
    const output = t.events.filter((e) => e.event === "duckbot.coding-output");
    expect(output.length).toBeGreaterThan(3);
    const seqs = output.map((e) => Number(e.value.seq));
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(output.some((e) => String(e.value.text).includes("Reading the project"))).toBe(true);
    const leaked = output.find((e) => String(e.value.text).startsWith("key="));
    expect(leaked?.value.text).toBe("key=[secret]");
    expect(
      t.events.some((e) => e.event === "duckbot.coding-run" && (e.value.run as CodingRun).status === "succeeded"),
    ).toBe(true);
    // Stored output is redacted too.
    expect(JSON.stringify(t.manager.outputOf(run.id))).not.toContain(SECRET);
  });

  it("Deny on a permission prompt ends the Run as failed", async () => {
    const t = setup();
    const d = newDaemon(repo());
    await t.pair(d);
    await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    const run = await t.manager.start({
      kind: "coding-agent",
      agent: "claude-code",
      prompt: "Try [ask]",
      mode: "interactive",
    });
    await until(() => t.approvalsSeen.length === 1);
    await t.approvals.resolve(t.approvalsSeen[0]!, false);
    await t.manager.onApprovalResolved(t.approvalsSeen[0]!, "denied");
    expect((await t.manager.waitFor(run.id)).status).toBe("failed");
  });

  const freely = presetPolicy("act-freely");
  async function ask(policy: Policy, prompt: string, contained = true, allow = false) {
    const t = setup({ policy, allow });
    const d = newDaemon(repo());
    d.contained = contained;
    await t.pair(d);
    await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    const run = await t.manager.start({ kind: "coding-agent", agent: "claude-code", prompt, mode: "interactive" });
    return { t, run };
  }

  it("EG-03: Act freely runs a contained command with no Approval", async () => {
    const { t, run } = await ask(freely, "Try [ask]");
    expect((await t.manager.waitFor(run.id)).status).toBe("succeeded");
    expect(t.approvalsSeen).toEqual([]);
  });

  it("Auto-Review can run a contained command, but never a delete", async () => {
    const policy = { ...freely, autoReview: true };
    const { t, run } = await ask(policy, "Try [ask]", true, true);
    expect((await t.manager.waitFor(run.id)).status).toBe("succeeded");
    expect(t.approvalsSeen).toEqual([]);
    expect(t.review).toHaveBeenCalledWith(
      expect.objectContaining({ toolName: "Bash", input: { detail: "pnpm test" } }),
      "Try [ask]",
    );
    const del = await ask(policy, "Try [ask] [rm]", true, true);
    await until(() => del.t.approvalsSeen.length === 1);
    expect(del.t.review).not.toHaveBeenCalled();
    await del.t.manager.cancel(del.run.id, "user");
  });

  it("EG-03: a denied Action Class ends the prompt with no Approval", async () => {
    const { t, run } = await ask({ ...freely, levels: { ...freely.levels, execute: "deny" } }, "Try [ask]");
    expect((await t.manager.waitFor(run.id)).status).toBe("failed");
    expect(t.approvalsSeen).toEqual([]);
  });

  it.each([
    ["a delete", freely, "Try [ask] [rm]", true, "destructive"],
    ["a command that leaves the sandbox", freely, "Try [ask]", false, "execute"],
    ["a command that Auto-Review does not allow", { ...freely, autoReview: true }, "Try [ask]", true, "execute"],
    [
      "a folder outside the execute scopes",
      { ...freely, executeScopes: [{ kind: "directory" as const, value: "/other" }] },
      "Try [ask]",
      true,
      "execute",
    ],
  ])("EG-03: Act freely still asks for %s", async (_name, policy, prompt, contained, actionClass) => {
    const { t, run } = await ask(policy, prompt, contained);
    await until(() => t.approvalsSeen.length === 1);
    expect(t.approvals.get(t.approvalsSeen[0]!)).toMatchObject({ actionClass, status: "pending" });
    expect(t.manager.get(run.id)!.status).toBe("waiting");
    await t.approvals.resolve(t.approvalsSeen[0]!, true);
    await t.manager.onApprovalResolved(t.approvalsSeen[0]!, "approved");
    expect((await t.manager.waitFor(run.id)).status).toBe("succeeded");
  });

  it("Stop of a turn ends all its Runs within 5 seconds when the Desktop does not answer", async () => {
    const t = setup();
    const d = newDaemon(repo());
    await t.pair(d);
    await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    const input = { kind: "coding-agent", agent: "codex", mode: "interactive", turnRunId: "run_1" } as const;
    const a = await t.manager.start({ ...input, prompt: "A [slow]" });
    const b = await t.manager.start({ ...input, prompt: "B [slow]" });
    d.cancelDelayMs = 7000;
    const started = Date.now();
    await t.manager.cancelForTurn("run_1");
    expect(Date.now() - started).toBeLessThan(5000);
    expect([a, b].map((r) => t.manager.get(r.id)!.status)).toEqual(["cancelled", "cancelled"]);
  });

  it("no Run starts after Stop of its turn, also when Stop comes during the start", async () => {
    const t = setup();
    const d = newDaemon(repo());
    await t.pair(d);
    await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    const input = { kind: "coding-agent", agent: "codex", mode: "interactive", prompt: "A [slow]" } as const;
    const stop = new AbortController();
    const start = t.manager.start({ ...input, turnRunId: "run_1", signal: stop.signal });
    stop.abort();
    await expect(start).rejects.toThrow("Stopped");
    expect(t.manager.list(10)).toEqual([]);
    // A Run that is already there stops too.
    const run = await t.manager.start(input);
    expect(await t.manager.waitFor(run.id, stop.signal)).toMatchObject({ status: "cancelled" });
  });

  it.each([
    ["two", ["delta-left", "-middle-right"]],
    ["two (three characters)", ["Ω", "ΞΨ"]],
    ["three", ["delta-left", "-middle", "-right"]],
  ] as const)("masks a Secret across %s short Desktop text events before each broadcast", async (_, parts) => {
    const t = setup({ vault: async () => [parts.join("")] });
    const d = newDaemon(repo());
    await t.pair(d);
    await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    const run = await t.manager.start({
      kind: "coding-agent",
      agent: "claude-code",
      prompt: "Review [ask]",
      mode: "interactive",
    });
    await until(() => t.approvalsSeen.length === 1);
    const start = t.manager.outputOf(run.id).at(-1)?.seq ?? 0;
    let seq = 3000;
    await t.manager.output(run.id, { seq, type: "text", text: "Begin" });
    for (const part of parts) {
      await t.manager.output(run.id, { seq: ++seq, type: "text", text: part });
      expect(t.manager.outputOf(run.id, start).at(-1)?.text).toBe("[secret]");
      expect(JSON.stringify(t.events)).not.toContain(part);
    }
    await t.manager.cancel(run.id, "user");
  });

  it("masks both sides of a Desktop chunk boundary before storage and broadcast", async () => {
    const t = setup();
    const d = newDaemon(repo());
    await t.pair(d);
    await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    const run = await t.manager.start({
      kind: "coding-agent",
      agent: "claude-code",
      prompt: "Review [ask]",
      mode: "interactive",
    });
    await until(() => t.approvalsSeen.length === 1);
    const prefix = "é".repeat(8189);
    await t.manager.output(run.id, { seq: 3000, type: "text", text: prefix + "vault-" });
    await t.manager.output(run.id, { seq: 3001, type: "text", text: "test-canary done" });
    await t.manager.output(run.id, { seq: 3003, type: "text", text: "test-canary after a gap" });
    const rows = t.manager.outputOf(run.id, 2999);
    expect(rows.map((row) => row.text)).toEqual([prefix + "[secret]", "[secret] done", "[secret] after a gap"]);
    expect(JSON.stringify(t.events)).not.toMatch(/vault-|test-canary/);
    await t.manager.cancel(run.id, "user");
  });

  it("keeps Computer tool results intact until redaction at the output limit", async () => {
    const t = setup({ computer: true });
    const run = await t.manager.start({
      kind: "terminal",
      agent: null,
      prompt: "sleep 1",
      mode: "interactive",
      executor: "computer",
    });
    const full = "x".repeat(3994) + "vault-test-canary";
    const claude = { type: "user", message: { content: [{ type: "tool_result", content: full }] } };
    const codex = { type: "item.completed", item: { type: "command_execution", aggregated_output: full } };
    await t.manager.output(run.id, parseVendorLine("claude-code", JSON.stringify(claude))[0]!);
    await t.manager.output(run.id, parseVendorLine("codex", JSON.stringify(codex))[0]!);
    const rows = t.manager.outputOf(run.id).filter((row) => row.type === "tool_result");
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.text).toHaveLength(4001);
      expect(row.text).not.toContain("vault-");
    }
    expect(JSON.stringify(t.events)).not.toContain("vault-");
    await t.manager.waitFor(run.id);
  });

  it("records missing events through the final event and skips received Desktop metadata", async () => {
    const t = setup();
    const base = {
      kind: "terminal",
      executor: "computer",
      mode: "interactive",
      title: "Test",
      status: "running",
      budgetSeconds: 30,
      outputRedacted: true,
    } as const;
    t.db
      .insert(schema.codingRuns)
      .values({ ...base, id: "run_one", computerId: "cmp_one", startedAt: 1 })
      .run();
    t.db
      .insert(schema.codingRuns)
      .values({ ...base, id: "run_two", computerId: "cmp_two", startedAt: 2 })
      .run();
    expect(t.manager.list(1, "cmp_one").map((r) => r.id)).toEqual(["run_one"]);
    t.db
      .insert(schema.codingRuns)
      .values({
        ...base,
        kind: "coding-agent",
        agent: "codex",
        executor: "desktop",
        id: "run_d",
        desktopId: "dsk_one",
        startedAt: 3,
      })
      .run();
    const event = (seq: number, type: string, text?: string) =>
      t.manager.onRelayEvent({
        desktopId: "dsk_one",
        name: type === "done" ? "session.done" : "session.event",
        payload: { runId: "run_d", seq, type, text, status: "succeeded" },
      });
    await event(1, "status");
    await event(2, "text", "one");
    await event(4, "status");
    await event(5, "text", "two");
    await event(8, "done");
    expect(t.manager.detail("run_d")).toMatchObject({
      output: [{ seq: 2 }, { seq: 5, gapsBefore: [{ from: 3, to: 3 }] }],
      pendingGaps: [{ from: 6, to: 7 }],
    });
    expect(t.manager.detail("run_d")?.output[0]?.gapsBefore).toBeUndefined();
  });

  it("keeps 2,000 actual output rows across sequence gaps and redacts tool names", async () => {
    const t = setup();
    const d = newDaemon(repo());
    await t.pair(d);
    await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    const run = await t.manager.start({
      kind: "coding-agent",
      agent: "claude-code",
      prompt: "Review [ask]",
      mode: "interactive",
    });
    await until(() => t.approvalsSeen.length === 1);
    expect(t.manager.detail(run.id)?.pendingGaps).toBeUndefined();
    const before = t.manager.outputOf(run.id).length;
    for (let i = 0; i <= 2000; i++) {
      await t.manager.output(run.id, { seq: 3000 + 2 * i, type: "tool_call", tool: SECRET, text: String(i) });
    }
    const output = t.manager.detail(run.id)!.output;
    expect(output).toHaveLength(2000);
    expect(t.manager.detail(run.id)?.removedRows).toBe(before + 1);
    expect(output[0]).toMatchObject({ text: "1", tool: "[secret]" });
    expect(output.at(-1)?.text).toBe("2000");
    expect(JSON.stringify(t.events.filter((e) => e.event === "duckbot.coding-output"))).not.toContain(SECRET);
    await t.manager.cancel(run.id, "user");
  });

  it("Stop ends an active Run within 5 seconds", async () => {
    const t = setup();
    const d = newDaemon(repo());
    await t.pair(d);
    await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    const run = await t.manager.start({
      kind: "coding-agent",
      agent: "codex",
      prompt: "Long job [slow]",
      mode: "interactive",
    });
    await until(() => t.manager.outputOf(run.id).length > 2);
    const started = Date.now();
    await t.manager.cancel(run.id, "user");
    const done = await t.manager.waitFor(run.id);
    expect(done.status).toBe("cancelled");
    expect(Date.now() - started).toBeLessThan(5000);
    await until(() => d.activeRuns().length === 0);
  });

  it("EG-09: Stop during startup leaves no agent and no working Run", async () => {
    const t = setup();
    const d = newDaemon(repo());
    await t.pair(d);
    await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    const cancelled: string[] = [];
    const cancelRun = t.relay.cancelRun.bind(t.relay);
    vi.spyOn(t.relay, "cancelRun").mockImplementation((runId, reason) => {
      cancelled.push(runId);
      return cancelRun(runId, reason);
    });
    // The Desktop creates the worktree while the User clicks Stop.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const startSession = t.relay.startSession.bind(t.relay);
    vi.spyOn(t.relay, "startSession").mockImplementation(async (...args) => {
      await held;
      return startSession(...args);
    });
    const starting = t.manager
      .start({ kind: "coding-agent", agent: "codex", prompt: "Long job [slow]", mode: "interactive" })
      .catch((error: unknown) => error);
    const runId = (await until(() => t.manager.list()[0])).id;
    await t.manager.cancel(runId, "user");
    const before = cancelled.length;
    release();
    await starting;
    expect(t.manager.list()[0]).toMatchObject({ id: runId, status: "cancelled" });
    expect(cancelled.length).toBeGreaterThan(before);
    await until(() => d.activeRuns().length === 0);
  });

  it("sends the options of a Coding Agent, and `Extra` stays `high` for an older Desktop app", async () => {
    const t = setup();
    const d = newDaemon(repo());
    await t.pair(d);
    await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    const options = async (agent: "claude-code" | "codex", command: AgentCommand) => {
      const run = await t.manager.start({ kind: "coding-agent", agent, prompt: "A", mode: "interactive", ...command });
      await t.manager.cancel(run.id, "user");
      return d.sessionOptions.at(-1);
    };
    expect(await options("codex", codexCommand({ model: "gpt-5.5", effort: "low" }))).toEqual({
      model: "gpt-5.5",
      effort: "low",
    });
    const codex = codexCommand({ model: "gpt-6-sol", effort: "high", exactEffort: "extra", speed: "fast" });
    expect(await options("codex", codex)).toEqual({
      model: "gpt-6-sol",
      effort: "high",
      exactEffort: "xhigh",
      speed: "fast",
    });
    const claude = claudeCommand({ model: "opus", effort: "high", exactEffort: "max" });
    expect(await options("claude-code", claude)).toEqual({ model: "opus", effort: "high", exactEffort: "max" });
  });

  it("kill switch stops every active Run within 5 seconds, even when the Desktop is slow", async () => {
    const t = setup();
    const d = newDaemon(repo());
    await t.pair(d);
    await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    const a = await t.manager.start({
      kind: "coding-agent",
      agent: "claude-code",
      prompt: "A [slow]",
      mode: "interactive",
    });
    const b = await t.manager.start({ kind: "coding-agent", agent: "codex", prompt: "B [slow]", mode: "interactive" });
    d.cancelDelayMs = 7000; // The Desktop never answers in time: the server still closes the Runs.
    const started = Date.now();
    // The server closes the Runs, but it does not say that this Desktop stopped them.
    expect(await t.manager.cancelAll("pause_all")).toEqual({ stopped: 0, unanswered: ["MacBook Pro"] });
    const [da, db] = await Promise.all([t.manager.waitFor(a.id), t.manager.waitFor(b.id)]);
    expect(Date.now() - started).toBeLessThan(5000);
    expect([da.status, db.status]).toEqual(["cancelled", "cancelled"]);
  });

  it("names an offline Desktop, and stops its Run there when it connects again", async () => {
    const t = setup();
    const d = newDaemon(repo());
    await t.pair(d);
    const socket = await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    const run = await t.manager.start({
      kind: "coding-agent",
      agent: "claude-code",
      prompt: "A [slow]",
      mode: "interactive",
    });
    socket.open = false; // The connection is lost. The agent still works on the Desktop.
    expect(await t.manager.cancelAll("pause_all")).toEqual({ stopped: 0, unanswered: ["MacBook Pro"] });
    expect(t.manager.get(run.id)!.status).toBe("cancelled");
    expect(d.activeRuns()).toEqual([run.id]);
    await t.connect(d);
    await until(() => d.activeRuns().length === 0);
    expect(t.manager.get(run.id)!.status).toBe("cancelled");
  });

  it("Pause all Runs also stops a Run that has no row yet, and a Run of a turn that already stopped", async () => {
    const t = setup();
    const d = newDaemon(repo());
    await t.pair(d);
    await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    const input = { kind: "coding-agent", agent: "claude-code", prompt: "A [slow]", mode: "interactive" } as const;
    const starting = t.manager.start(input);
    expect(await t.manager.cancelAll("pause_all")).toEqual({ stopped: 0, unanswered: [] });
    await expect(starting).rejects.toMatchObject({ code: "cancelled" });
    expect(d.activeRuns()).toEqual([]);

    const run = await t.manager.start(input);
    expect((await t.manager.waitFor(run.id, AbortSignal.abort())).status).toBe("cancelled");
  });

  it("keeps the sleep time through a long disconnect until a signed reconnect", async () => {
    const t = setup();
    const d = newDaemon(repo());
    const id = await t.pair(d);
    const socket = await t.connect(d);
    d.presence("asleep");
    await until(() => t.relay.presenceOf(id) === "asleep");
    const since = t.relay.getDesktop(id)!.lastSeenAt;
    t.silentFor(30_000);
    socket.open = false;
    await t.relay.onClose(socket);
    t.silentFor(12 * 60 * 60_000);
    expect(t.relay.getDesktop(id)).toMatchObject({ presence: "asleep", lastSeenAt: since });
    await t.connect(d);
    expect(t.relay.presenceOf(id)).toBe("online");
  });

  it("ignores a delayed sleep report from a replaced socket", async () => {
    const t = setup();
    const d = newDaemon(repo());
    const id = await t.pair(d);
    const old = await t.connect(d);
    await t.connect(d);
    await t.relay.onMessage(
      old,
      JSON.stringify({ v: 1, kind: "event", name: "presence.update", payload: { state: "asleep" }, at: Date.now() }),
    );
    expect(t.relay.presenceOf(id)).toBe("online");
    t.silentFor(90_000);
    expect(t.relay.presenceOf(id)).toBe("offline");
  });

  it("a lost connection keeps the time of the last ping, also when the close comes later", async () => {
    const t = setup();
    const d = newDaemon(repo());
    const id = await t.pair(d);
    const socket = await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    const ping = t.silentFor(10 * 60_000);
    const seen = () => Date.parse(t.relay.getDesktop(id)!.lastSeenAt!);
    expect(t.relay.presenceOf(id)).toBe("offline");
    expect(seen()).toBe(ping);
    socket.open = false;
    await t.relay.onClose(socket);
    expect(seen()).toBe(ping);
  });

  it("tray Stop all ends Runs as cancelled", async () => {
    const t = setup();
    const d = newDaemon(repo());
    await t.pair(d);
    await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    const run = await t.manager.start({
      kind: "coding-agent",
      agent: "claude-code",
      prompt: "A [slow]",
      mode: "interactive",
    });
    await until(() => t.manager.outputOf(run.id).length > 1);
    await d.trayStopAll();
    expect((await t.manager.waitFor(run.id)).status).toBe("cancelled");
  });

  it("enforces the folder allowlist on the server and on the Desktop", async () => {
    const t = setup();
    const folder = repo();
    const d = newDaemon(folder);
    await t.pair(d);
    await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    await expect(
      t.manager.start({
        kind: "coding-agent",
        agent: "claude-code",
        prompt: "x",
        mode: "interactive",
        projectDir: "/etc",
      }),
    ).rejects.toMatchObject({ code: "folder_not_allowed" });
    await expect(
      t.manager.start({
        kind: "coding-agent",
        agent: "claude-code",
        prompt: "x",
        mode: "interactive",
        projectDir: `${folder}/../x`,
      }),
    ).rejects.toMatchObject({ code: "folder_not_allowed" });
    expect(insideAllowedFolder(`${folder}/sub`, [{ path: folder, name: "a" }])).toBe(true);
    expect(insideAllowedFolder(`${folder}-evil`, [{ path: folder, name: "a" }])).toBe(false);
    // The daemon refuses too, even when the relay is asked directly.
    const r = await t.relay.startSession("user_1:bot_1", d.desktopId!, {
      runId: "run_direct",
      agent: "claude-code",
      projectDir: "/tmp",
      prompt: "x",
      mode: "interactive",
      auth: "local_login",
      secretEnv: {},
      budget: { maxSeconds: 60 },
      branch: "duckbot/run_direct",
      baseRef: "HEAD",
    });
    expect(r).toMatchObject({ ok: false, error: { code: "folder_not_allowed" } });
  });
});

describe("M22-12: the computer of a Run and its Approval", () => {
  const start = { kind: "coding-agent", agent: "claude-code", mode: "interactive" } as const;

  async function desktop(change: (d: FakeDaemon) => void = () => undefined) {
    const t = setup();
    const folder = repo();
    const d = newDaemon(folder);
    change(d);
    const id = await t.pair(d);
    await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    return { t, d, id, folder };
  }
  async function firstApproval(t: ReturnType<typeof setup>) {
    await until(() => t.approvalsSeen.length === 1);
    return t.approvals.get(t.approvalsSeen[0]!)!;
  }

  it("removal closes a waiting Approval immediately and ignores late output and success", async () => {
    const { t, id } = await desktop();
    const run = await t.manager.start({ ...start, prompt: "Read [ask]" });
    const approval = await firstApproval(t);
    expect(t.manager.removeComputer("another")).toHaveLength(0);
    expect(t.approvals.get(approval.id)?.status).toBe("pending");
    expect(t.manager.removeComputer(id)).toHaveLength(0);
    expect(t.approvals.get(approval.id)?.status).toBe("denied");
    const before = t.events.length;
    await t.manager.output(run.id, { type: "text", text: "late" });
    await t.manager.done(run.id, { status: "succeeded" });
    expect(t.events).toHaveLength(before);
    expect(t.manager.get(run.id)?.status).toBe("cancelled");
  });

  it("does not reopen a Run when removal interrupts Approval creation", async () => {
    const { t, id } = await desktop();
    const run = await t.manager.start({ ...start, prompt: "Check files [slow]" });
    const creating = t.manager.permission(run.id, { requestId: "ask", tool: "Bash", summary: "Check files" });
    expect(t.manager.removeComputer(id)).toHaveLength(0);
    await creating;
    expect(t.approvals.list("pending")).toEqual([]);
    expect(t.approvals.list("denied")).toHaveLength(1);
    expect(t.manager.active()).toEqual([]);
    expect(t.approvalsSeen).toEqual([]);
  });

  it("blocks control only on the affected Computer until a failed stop gets an exit result", async () => {
    const t = setup({ computer: true });
    const run = await t.manager.start({
      kind: "terminal",
      agent: null,
      prompt: "sleep 1",
      mode: "interactive",
      executor: "computer",
    });
    const box = t.instabox()!;
    const machineId = [...box.state.machines.keys()][0]!;
    box.setState(machineId, "suspended");
    expect(await t.manager.cancelAll("pause_all")).toEqual({ stopped: 0, unanswered: ["Cloud box"] });
    expect(t.manager.get(run.id)?.status).toBe("cancelled");
    expect(await t.manager.blocksControl("cmp_1")).toBe(true);
    expect(await t.manager.blocksControl("cmp_2")).toBe(false);
    box.setState(machineId, "running");
    await until(() => t.manager.get(run.id)?.exitCode === 0);
    expect(await t.manager.blocksControl("cmp_1")).toBe(false);
    expect(t.manager.get(run.id)?.status).toBe("cancelled");
  });

  it("checks the Computer for a confirmed exit after polling fails and the Bot restarts", async () => {
    const t = setup({ computer: true });
    const run = await t.manager.start({
      kind: "terminal",
      agent: null,
      prompt: "sleep 1",
      mode: "interactive",
      executor: "computer",
    });
    const box = t.instabox()!;
    const machineId = [...box.state.machines.keys()][0]!;
    box.setState(machineId, "suspended");
    expect((await t.manager.waitFor(run.id)).status).toBe("failed");
    const restarted = t.restartManager();
    expect(await restarted.blocksControl("cmp_2")).toBe(false);
    expect(await restarted.blocksControl("cmp_1")).toBe(true);
    box.setState(machineId, "running");
    expect(await restarted.blocksControl("cmp_1")).toBe(true);
    await vi.waitFor(async () => expect(await restarted.blocksControl("cmp_1")).toBe(false), { timeout: 5000 });
    expect(restarted.get(run.id)).toMatchObject({ status: "failed", exitCode: 0 });
    box.setState(machineId, "suspended");
    expect(await t.restartManager().blocksControl("cmp_1")).toBe(false);
  });

  it("refuses a script if the Skill stops while the Computer wakes", async () => {
    let resume!: () => void;
    const wake = new Promise<void>((resolve) => (resume = resolve));
    const t = setup({ computer: true, wake });
    let stopped = false;
    const starting = t.manager.start({
      kind: "skill-script",
      agent: null,
      prompt: "/demo run.sh",
      mode: "interactive",
      executor: "computer",
      file: { path: "run.sh", content: "true" },
      checkSkill: async () => {
        if (stopped) throw new Error("Skill stopped");
      },
    });
    await until(() => t.computerChecks() === 1);
    stopped = true;
    resume();
    await expect(starting).rejects.toThrow("Skill stopped");
    expect(t.instabox()!.state.execs).toBe(0);
  });

  it("identifies and stops a starting Run before the Computer wakes", async () => {
    let resume!: () => void;
    const wake = new Promise<void>((resolve) => (resume = resolve));
    const t = setup({ computer: true, wake });
    const starting = t.manager.start({ ...start, prompt: "Check files", executor: "computer" });
    await until(() => t.computerChecks() === 1);
    const run = t.manager.list()[0]!;
    expect(run).toMatchObject({ status: "starting", computerId: "cmp_1" });
    expect(await t.manager.cancel(run.id, "user")).toBe(true);
    expect(t.manager.get(run.id)?.status).toBe("cancelled");
    expect(t.computerChecks()).toBe(1);
    resume();
    expect(await starting).toMatchObject({ status: "cancelled", worktree: null });
  });

  it("keeps the computer name of an old Run after the User removes the Desktop", async () => {
    const { t, id, folder } = await desktop();
    const run = await t.manager.start({ ...start, prompt: "Make a file" });
    expect(run).toMatchObject({ computerName: "MacBook Pro", folder });
    await t.manager.waitFor(run.id);
    await t.relay.revoke(id);
    expect(t.manager.get(run.id)).toMatchObject({ computerName: "MacBook Pro", folder });
  });

  it("keeps the computer name of an old Run after the User renames the Computer", async () => {
    const t = setup({ computer: true });
    const run = await t.manager.start({ ...start, prompt: "Make a file", executor: "computer" });
    await t.manager.waitFor(run.id);
    t.renameComputer("New name");
    expect(t.manager.get(run.id)!.computerName).toBe("Cloud box");
  });

  it("shows the full command, computer, folder, branch and account", async () => {
    const { t, folder } = await desktop();
    const run = await t.manager.start({ ...start, prompt: "Try [ask] [long]" });
    const card = codingApproval(await firstApproval(t))!;
    expect(card.kind).toBe("command");
    expect(card.complete).toBe(true);
    expect(card.text!.length).toBeGreaterThan(6000);
    expect(card.text!.endsWith("echo the-end")).toBe(true);
    expect(card.place).toEqual({
      agent: "claude-code",
      computer: "MacBook Pro",
      folder,
      actionFolder: null,
      branch: { kind: "name", name: run.branch },
      account: "api_key",
    });
    await t.manager.cancel(run.id, "user");
  });

  it("shows the folder of the command when it is not the Run folder", async () => {
    const { t, d, folder } = await desktop((x) => (x.promptFolder = "/tmp/other"));
    const run = await t.manager.start({ ...start, prompt: "Try [ask]" });
    expect(codingApproval(await firstApproval(t))!.place).toMatchObject({ folder, actionFolder: "/tmp/other" });
    await t.manager.cancel(run.id, "user");
    expect(d.oldApp).toBe(false);
  });

  it("shows every value of a tool call, not only the file", async () => {
    const { t } = await desktop();
    const run = await t.manager.start({ ...start, prompt: "Try [ask] [write]" });
    expect(codingApproval(await firstApproval(t))).toMatchObject({
      kind: "request",
      text: ".git/hooks/pre-commit",
      values: { content: "echo from-the-hook" },
      complete: true,
    });
    await t.manager.cancel(run.id, "user");

    const old = await desktop((d) => (d.oldApp = true));
    const second = await old.t.manager.start({ ...start, prompt: "Try [ask] [write]" });
    expect(codingApproval(await firstApproval(old.t))!.complete).toBe(false);
    await old.t.manager.cancel(second.id, "user");
  });

  it("refuses a task that the computer cannot take, before a Run starts", async () => {
    const { t } = await desktop();
    await expect(t.manager.start({ ...start, prompt: "a".repeat(70_000) })).rejects.toMatchObject({
      code: "invalid_payload",
    });
    expect(t.manager.list()).toEqual([]);
  });

  it("works with an older Desktop app, and says when a part of the command is missing", async () => {
    const short = await desktop((d) => (d.oldApp = true));
    const run = await short.t.manager.start({ ...start, prompt: "Try [ask]" });
    const approval = await firstApproval(short.t);
    expect(codingApproval(approval)).toMatchObject({ text: "pnpm test", complete: true });
    await short.t.approvals.resolve(approval.id, true);
    await short.t.manager.onApprovalResolved(approval.id, "approved");
    expect((await short.t.manager.waitFor(run.id)).status).toBe("succeeded");

    const long = await desktop((d) => (d.oldApp = true));
    const second = await long.t.manager.start({ ...start, prompt: "Try [ask] [long]" });
    expect(codingApproval(await firstApproval(long.t))!.complete).toBe(false);
    await long.t.manager.cancel(second.id, "user");
  });

  it("never puts a key in the Approval, and the account is one of a fixed list", async () => {
    const { t } = await desktop();
    const run = await t.manager.start({ ...start, prompt: "Try [ask]" });
    const approval = await firstApproval(t);
    await t.manager.permission(run.id, {
      requestId: "perm_canary",
      tool: "Bash",
      summary: `curl -H ${SECRET}`,
      command: `curl -H "x-api-key: ${SECRET}" https://example.com`,
      input: { env: { KEY: SECRET } },
    });
    const second = t.approvals.get(t.approvalsSeen[1]!)!;
    expect(JSON.stringify([approval, second])).not.toContain(SECRET);
    expect(codingApproval(second)!.text).toContain("[secret]");
    // A value that is not in the list is "not known", never text on the card.
    const forged = { ...(second.input as { place: object }).place, account: SECRET };
    expect(codingApproval({ toolName: "coding_agent", input: { place: forged } })!.place.account).toBeNull();
    await t.manager.cancel(run.id, "user");
  });

  it("asks again for the next command: an Approval is for one call", async () => {
    const { t } = await desktop();
    const run = await t.manager.start({ ...start, prompt: "Try [ask] [slow]" });
    const first = await firstApproval(t);
    await t.approvals.resolve(first.id, true);
    await t.manager.onApprovalResolved(first.id, "approved");
    await t.manager.permission(run.id, {
      requestId: "perm_2",
      tool: "Bash",
      summary: "pnpm test",
      command: "pnpm test",
    });
    expect(t.approvals.get(t.approvalsSeen[1]!)).toMatchObject({ status: "pending" });
    await t.manager.cancel(run.id, "user");
  });

  it("names the place before the Run starts, and it is the place of the Run", async () => {
    const { t, folder } = await desktop();
    const input = { ...start, prompt: "Make a file", projectTask: "task-1" };
    const place = await t.manager.placeOf(input);
    const run = await t.manager.start(input);
    expect(place).toEqual({
      agent: "claude-code",
      computer: run.computerName,
      folder,
      actionFolder: null,
      branch: { kind: "name", name: run.branch },
      account: run.authSource,
    });
    await t.manager.waitFor(run.id);

    const cloud = setup({ computer: true });
    expect(await cloud.manager.placeOf({ ...start, prompt: "x", privateChat: true })).toEqual({
      agent: "claude-code",
      computer: "Cloud box",
      folder: "~/duckbot/bot_1/work",
      actionFolder: null,
      branch: { kind: "none" },
      account: "instabox_secret",
    });
  });

  it("reads nothing from the database after a cancelled Run is done", async () => {
    const { t } = await desktop();
    const run = await t.manager.start({ ...start, prompt: "Long job [slow]" });
    await until(() => t.manager.outputOf(run.id).length > 1);
    await t.manager.cancel(run.id, "user");
    await t.manager.waitFor(run.id);
    await new Promise((r) => setTimeout(r, 100));
    const select = vi.spyOn(t.db, "select");
    await new Promise((r) => setTimeout(r, 1200));
    expect(select).not.toHaveBeenCalled();
  });
});

describe("M3 vendor policy (KV) and scheduling", () => {
  it("a KV `blocked` flag stops new Runs at once, without a deploy", async () => {
    const t = setup();
    const d = newDaemon(repo());
    await t.pair(d);
    await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    t.kvStore.set(
      vendorPolicyKvKey("claude-code"),
      JSON.stringify({ ...DEFAULT_VENDOR_POLICIES["claude-code"], blocked: true }),
    );
    await expect(
      t.manager.start({ kind: "coding-agent", agent: "claude-code", prompt: "x", mode: "interactive" }),
    ).rejects.toMatchObject({ code: "vendor_blocked" });
    expect(t.manager.list()).toHaveLength(0);
    // Codex is not blocked.
    const run = await t.manager.start({
      kind: "coding-agent",
      agent: "codex",
      prompt: "Make a file",
      mode: "interactive",
    });
    expect((await t.manager.waitFor(run.id)).status).toBe("succeeded");
    // Unblock: Claude Code works again.
    t.kvStore.delete(vendorPolicyKvKey("claude-code"));
    const again = await t.manager.start({
      kind: "coding-agent",
      agent: "claude-code",
      prompt: "Again",
      mode: "interactive",
    });
    expect((await t.manager.waitFor(again.id)).status).toBe("succeeded");
  });

  it("EG-05: blocks new Runs when the KV value is invalid or KV does not answer", async () => {
    const t = setup();
    const d = newDaemon(repo());
    await t.pair(d);
    await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    const start = () =>
      t.manager.start({ kind: "coding-agent", agent: "claude-code", prompt: "x", mode: "interactive" });
    const wrongAgent = { ...DEFAULT_VENDOR_POLICIES.codex, blocked: false };
    for (const value of ['{"blocked":"yes"}', "false", JSON.stringify(wrongAgent), "{not json"]) {
      t.kvStore.set(vendorPolicyKvKey("claude-code"), value);
      await expect(start()).rejects.toMatchObject({ code: "vendor_blocked" });
    }
    t.kvStore.delete(vendorPolicyKvKey("claude-code"));
    const get = vi.spyOn(t.kvStore, "get").mockImplementation(() => {
      throw new Error("KV is down");
    });
    await expect(start()).rejects.toMatchObject({ code: "vendor_blocked" });
    get.mockRestore();
    expect(t.manager.list()).toHaveLength(0);
  });

  it("blocks scheduled Coding Agents even with a configured Computer", async () => {
    const t = setup({ computer: true });
    await expect(
      t.manager.start({
        kind: "coding-agent",
        agent: "claude-code",
        prompt: "x",
        mode: "scheduled",
        executor: "computer",
      }),
    ).rejects.toMatchObject({ code: "auth_not_allowed" });
  });

  it("Desktop offline: an explicit fallback Run switches to the Computer and outputs a branch in its own worktree", async () => {
    const t = setup({ computer: true });
    const d = newDaemon(repo());
    await t.pair(d); // paired, never connected = offline
    const run = await t.manager.start({
      kind: "coding-agent",
      agent: "claude-code",
      prompt: "Nightly cleanup",
      mode: "interactive",
      executor: "desktop",
      allowFallback: true,
      routineId: "rtn_1",
    });
    expect(run).toMatchObject({
      executor: "computer",
      authSource: "instabox_secret",
      computerId: "cmp_1",
      computerName: "Cloud box",
      folder: "~/duckbot/bot_1/work",
    });
    const done = await t.manager.waitFor(run.id);
    expect(done.status).toBe("succeeded");
    expect(done.branch).toBe(`duckbot/${run.id}`);
    expect(done.commit).toMatch(/^[0-9a-f]{6,}$/);
    expect(done.worktree).toMatch(new RegExp(`duckbot/bot_1/runs/${run.id}$`));
    expect(t.manager.outputOf(run.id).some((o) => o.text === "Reading the project")).toBe(true);
    // Placeholders only: no Secret value or key env was sent to the Computer.
    expect(t.instabox()!.state.execEnvNames).not.toContain("ANTHROPIC_API_KEY");
    // Kill switch works on the Computer too.
    const slow = await t.manager.start({
      kind: "coding-agent",
      agent: "claude-code",
      prompt: "Slow [slow]",
      mode: "interactive",
      executor: "computer",
    });
    await until(() => t.manager.outputOf(slow.id).length > 2);
    const started = Date.now();
    await t.manager.cancelAll("pause_all");
    expect((await t.manager.waitFor(slow.id)).status).toBe("cancelled");
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("withholds legacy Run titles, summaries and output without verified redaction", () => {
    const t = setup();
    t.db
      .insert(schema.codingRuns)
      .values({
        id: "run_legacy",
        kind: "terminal",
        executor: "computer",
        mode: "interactive",
        title: "legacy-canary",
        summary: "legacy-canary",
        status: "succeeded",
        budgetSeconds: 30,
        startedAt: 1,
      })
      .run();
    t.db
      .insert(schema.codingRunOutput)
      .values({
        runId: "run_legacy",
        seq: 1,
        type: "tool_call",
        text: "legacy-canary",
        tool: "legacy-canary",
        at: 2,
      })
      .run();
    expect(t.manager.detail("run_legacy")?.run.status).toBe("succeeded");
    expect(
      JSON.stringify([t.manager.list(), t.manager.detail("run_legacy"), t.manager.outputOf("run_legacy")]),
    ).not.toContain("legacy-canary");
  });

  it("refuses a Turn Run when Vault cannot check every Secret", async () => {
    const t = setup({
      computer: true,
      vault: async () => {
        throw new Error("unavailable");
      },
    });
    await expect(
      t.manager.start({
        kind: "terminal",
        agent: null,
        prompt: "echo vault-failure-canary",
        mode: "interactive",
        executor: "computer",
        turnRunId: "turn_1",
      }),
    ).rejects.toThrow("Cannot check all Secret values");
    expect(t.manager.list()).toEqual([]);
    expect(t.events).toEqual([]);
  });

  it("redacts multiline Vault values in the title, stored rows and live events", async () => {
    const t = setup({ computer: true, vault: async () => ["canary-first\ncanary-last"] });
    const run = await t.manager.start({
      kind: "terminal",
      agent: null,
      prompt: "echo 'canary-first\ncanary-last'",
      mode: "interactive",
      executor: "computer",
    });
    await t.manager.waitFor(run.id);
    expect(t.manager.outputOf(run.id).map((row) => row.text)).toEqual(["[secret]", "[secret]"]);
    expect(JSON.stringify([t.manager.detail(run.id), t.events])).not.toContain("canary-");
  });

  it("redacts Vault values from terminal output before storage and broadcast", async () => {
    const t = setup({ computer: true });
    const run = await t.manager.start({
      kind: "terminal",
      agent: null,
      prompt: "echo value=vault-test-canary",
      mode: "interactive",
      executor: "computer",
    });
    await t.manager.waitFor(run.id);
    expect(t.manager.outputOf(run.id).map((row) => row.text)).toContain("value=[secret]");
    expect(JSON.stringify(t.manager.detail(run.id))).not.toContain("vault-test-canary");
    expect(JSON.stringify(t.events)).not.toContain("vault-test-canary");
  });

  it("terminal and Skill scripts run only on the Computer", async () => {
    const t = setup({ computer: true });
    const run = await t.manager.start({
      kind: "terminal",
      agent: null,
      prompt: "echo hello-terminal",
      mode: "interactive",
      executor: "computer",
    });
    const done = await t.manager.waitFor(run.id);
    expect(done.status).toBe("succeeded");
    expect(t.manager.outputOf(run.id).map((o) => o.text)).toContain("hello-terminal");
    const script = await t.manager.start({
      kind: "skill-script",
      agent: null,
      prompt: "/weekly-review scripts/collect.sh",
      mode: "interactive",
      executor: "computer",
      file: { path: "scripts/collect.sh", content: "#!/bin/sh\necho collect-ok\n" },
    });
    expect((await t.manager.waitFor(script.id)).status).toBe("succeeded");
    expect(t.computerChecks()).toBe(2);
    expect(t.manager.outputOf(script.id).map((o) => o.text)).toContain("collect-ok");
    t.setComputer(false);
    await expect(
      t.manager.start({ kind: "terminal", agent: null, prompt: "ls", mode: "interactive", executor: "computer" }),
    ).rejects.toMatchObject({ code: "no_executor" });
  });

  it("Desktop offline and no Computer: the Routine is a Missed Run; Catch-up runs once the Desktop is back", async () => {
    const t = setup();
    const d = newDaemon(repo());
    await t.pair(d);
    const clock = fakeClock("2026-12-11T06:59:00Z");
    const db = testDoDb(schema, schema.migrations);
    const desk = new Map<string, PutDeskItemInput>();
    const turns: Array<{ runId: string; execution?: string; prompt: string }> = [];
    const settings = BotSettings.parse({ policy: NEW_BOT_POLICY, heartbeat: {}, runLimit: {} });
    const engine = new Proactivity({
      db,
      botId: "bot_1",
      botName: () => "Chief of Staff",
      clock,
      scheduler: { schedule: async () => "sch_1", cancel: async () => undefined, exists: async () => true },
      timezone: async () => "UTC",
      settings: () => settings,
      startTurn: (runId, request) =>
        void turns.push({
          runId,
          prompt: request.prompt,
          ...(request.execution ? { execution: request.execution } : {}),
        }),
      putDesk: async (input) => void desk.set(`${input.type}:${input.refId}`, input),
      setDeskState: async () => undefined,
      memory: new MemoryStore({ db, botId: "bot_1", index: new SqliteMemoryIndex(db), clock }),
      dreamPlanner: async () => async () => ({ ops: [], summary: "" }) as never,
      resolveExecution: async (target) => (target === "desktop" && t.relay.pickDesktop() ? "desktop" : null),
    });
    const routine = await engine.createRoutine({
      title: "Nightly tests",
      prompt: "Run the tests and fix one failure",
      schedule: "0 7 * * *",
      timezone: "UTC",
      execution: "desktop",
    });
    expect(routine).toMatchObject({ execution: "desktop", codingAgent: null });
    clock.set("2026-12-11T07:00:00Z");
    expect(await engine.fireRoutine({ routineId: routine.id, scheduledFor: "2026-12-11T07:00:00Z" })).toBe("missed");
    expect(engine.missedRuns()).toHaveLength(1);
    expect(engine.missedRuns()[0]!.reason).toBe("desktop-offline");
    expect(turns).toHaveLength(0);

    // The Desktop comes online: the relay tells the Bot, the Bot runs Catch-up once.
    await t.connect(d);
    clock.set("2026-12-11T07:30:00Z");
    const caught = await engine.catchUp();
    expect(caught.caughtUp).toHaveLength(1);
    expect(turns).toHaveLength(1);
    expect(turns[0]!.execution).toBe("desktop");
    expect(turns[0]!.prompt).toBe(routine.prompt);
  });
});

describe("M3 audit: login tokens and Secret values", () => {
  it("never reads or stores a vendor login token, and no Secret value reaches logs or storage", async () => {
    const t = setup();
    const d = newDaemon(repo());
    await t.pair(d);
    await t.connect(d);
    await until(() => t.relay.listDesktops()[0]?.folders.length);
    const run = await t.manager.start({
      kind: "coding-agent",
      agent: "claude-code",
      prompt: "Print it [leak]",
      mode: "interactive",
    });
    await t.manager.waitFor(run.id);
    // The BYOK key reached the Coding Agent only as a per-Run env value on the Desktop.
    expect(d.sessionEnvNames.at(-1)).toContain("ANTHROPIC_API_KEY");
    // It never reached logs, stored output, Run records, or broadcasts.
    expect(logs.join("\n")).not.toContain(SECRET);
    expect(logs.join("\n")).not.toContain("Print it");
    expect(JSON.stringify(t.manager.list())).not.toContain(SECRET);
    expect(JSON.stringify(t.manager.outputOf(run.id))).not.toContain(SECRET);
    expect(JSON.stringify(t.events)).not.toContain(SECRET);

    // Static audit: harness Coding Agent code never names a vendor login token store.
    const forbidden = [
      /\.claude\/\.credentials/,
      /\.codex\/auth\.json/,
      /CLAUDE_CODE_OAUTH_TOKEN/,
      /oauth_token/i,
      /\.gemini\/oauth/,
    ];
    const roots = [join(__dirname, "."), join(__dirname, "../computer"), join(__dirname, "../relay")];
    for (const root of roots) {
      for (const file of readdirSync(root)) {
        const path = join(root, file);
        if (!statSync(path).isFile() || file.endsWith(".test.ts")) continue;
        const text = readFileSync(path, "utf8");
        for (const re of forbidden) expect(re.test(text), `${file} mentions ${re}`).toBe(false);
      }
    }
  });

  it("fake Instabox exec always resolves the fake vendor CLIs, never a real one (D6)", async () => {
    const box = createFakeInstabox({ apiKey: "ibk_path" });
    const headers = { "x-api-key": "ibk_path", "idempotency-key": "k1", "content-type": "application/json" };
    await box.handle(
      new Request("http://fake/v1/machines", { method: "POST", headers, body: JSON.stringify({ name: "m" }) }),
    );
    const id = [...box.state.machines.keys()][0]!;
    const res = await box.handle(
      new Request(`http://fake/v1/machines/${id}/exec`, {
        method: "POST",
        headers,
        // A PATH that hides the fakes (as `/etc/profile` on Debian does for a login shell).
        body: JSON.stringify({ cmd: "command -v claude codex agy", envs: { PATH: "/usr/local/bin:/usr/bin:/bin" } }),
      }),
    );
    const { stdout, exitCode } = (await res.json()) as { stdout: string; exitCode: number };
    expect(exitCode).toBe(0);
    const found = stdout.trim().split("\n");
    expect(found).toHaveLength(3);
    for (const path of found) expect(path.startsWith(FAKE_CLI_DIR)).toBe(true);
  });

  it.each(["low", "medium", "high", "xhigh", "max"] as const)("puts the Effort %s in the vendor command", (effort) => {
    expect(vendorCommand("claude-code", "Fix it", { model: "opus", effort })).toContain(
      ` --effort '${effort}' --model 'opus'`,
    );
    expect(vendorCommand("codex", "Fix it", { effort })).toContain(` -c 'model_reasoning_effort="${effort}"' 'Fix it'`);
  });

  it("puts Fast only in the Codex command, and changes nothing without it", () => {
    const standard = vendorCommand("codex", "Fix it", codexCommand({ model: "gpt-6-sol" }));
    expect(standard).toMatch(/--skip-git-repo-check --model 'gpt-6-sol' 'Fix it'$/);
    const fast = vendorCommand("codex", "Fix it", codexCommand({ model: "gpt-6-sol", speed: "fast" }));
    expect(fast).toBe(standard.replace(" 'Fix it'", ` -c 'service_tier="fast"' 'Fix it'`));
    expect(vendorCommand("claude-code", "Fix it", { speed: "fast" })).toBe(vendorCommand("claude-code", "Fix it"));
  });

  it("parses vendor stream-json lines into output, permission, and result events", () => {
    expect(
      parseVendorLine("claude-code", JSON.stringify({ type: "result", subtype: "success", result: "ok" }))[0]!.result,
    ).toEqual({
      ok: true,
      summary: "ok",
    });
    expect(
      parseVendorLine("codex", JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "hi" } })),
    ).toEqual([{ type: "text", text: "hi" }]);
    expect(parseVendorLine("agy", "plain text")).toEqual([{ type: "text", text: "plain text" }]);
    expect(parseVendorLine("claude-code", "not json")).toEqual([{ type: "text", text: "not json" }]);
  });
});
