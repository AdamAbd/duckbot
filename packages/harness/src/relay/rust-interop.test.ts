import { describe, expect, it, vi } from "vite-plus/test";
import { canChatOnDesktop } from "../turn/agent-chat";
import { fakeDoStorage } from "../testing/do-sqlite";
import {
  bytesToBase64Url,
  newDesktopId,
  randomNonce,
  RelayCore,
  verifyEd25519,
  type RelayRunEvent,
  type RelaySocket,
  type RelaySocketAttachment,
} from "./relay-core";

/**
 * Interoperability with the real Rust daemon (`packages/bridge/src`), without the
 * app. Daemon frames below are byte-for-byte what the daemon emits: `serde_json::json!` without
 * `preserve_order` writes object keys in sorted order (`protocol.rs` `hello_auth`, `result_ok`,
 * `result_err`, `event_frame`; `runner.rs` payloads; `agents.rs` `DetectedAgent` with
 * `skip_serializing_if` on `version`). The Ed25519 signature is 64 raw bytes, base64url without
 * padding, over `duckbot-relay-vN\n<desktopId>\n<nonce>` (`pairing.rs` `sign_b64url`).
 *
 * Relay frames are checked with the daemon's own parse rules (`protocol.rs` `parse_relay_frame`,
 * `SessionStart::parse`, `is_safe_ref`, the `secretEnv` key rules), so a server change that the
 * daemon would reject fails here.
 */

// ---- Rust parse rules, ported 1:1 --------------------------------------------------------------

const B64URL = /^[A-Za-z0-9_-]+$/;
const FORBIDDEN_ENV = new Set([
  "PATH",
  "HOME",
  "TMPDIR",
  "SHELL",
  "USER",
  "LOGNAME",
  "LANG",
  "DYLD_INSERT_LIBRARIES",
  "DYLD_LIBRARY_PATH",
  "DYLD_FRAMEWORK_PATH",
  "LD_PRELOAD",
  "LD_LIBRARY_PATH",
  "NODE_OPTIONS",
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_CONFIG_COUNT",
  "GIT_CONFIG_GLOBAL",
  "GIT_CONFIG_SYSTEM",
  "GIT_EXEC_PATH",
]);
const isDesktopId = (s: string) => /^dsk_[0-9a-z]{26}$/.test(s);
const isRunId = (s: string) => /^run_[A-Za-z0-9_-]{1,60}$/.test(s);
const isSafeRef = (s: string) =>
  s.length > 0 &&
  s.length <= 200 &&
  !s.startsWith("-") &&
  !s.startsWith("/") &&
  !s.endsWith("/") &&
  !s.endsWith(".lock") &&
  !s.endsWith(".") &&
  !s.includes("..") &&
  !s.includes("//") &&
  !s.includes("@{") &&
  /^[A-Za-z0-9/_\-.~^]+$/.test(s);

type RustRelayFrame =
  | { kind: "challenge"; nonce: string; protocols: number[] }
  | { kind: "ok"; desktopId: string; heartbeatMs: number; maxFrameBytes: number }
  | { kind: "command"; id: string; name: string; payload: Record<string, unknown>; deadlineMs: number | null }
  | { kind: "pong" }
  | { kind: "revoked" }
  | { kind: "ignored" };

function rustParseRelayFrame(text: string): RustRelayFrame {
  const v = JSON.parse(text) as Record<string, unknown>;
  if (v.v !== 1 && v.v !== 2) throw new Error("WrongVersion");
  const str = (k: string) => {
    if (typeof v[k] !== "string") throw new Error(`Malformed(${k})`);
    return v[k] as string;
  };
  switch (str("kind")) {
    case "hello.challenge": {
      const nonce = str("nonce");
      if (nonce.length !== 43 || !B64URL.test(nonce)) throw new Error("Malformed(nonce)");
      return { kind: "challenge", nonce, protocols: (v.protocols as number[]) ?? [] };
    }
    case "hello.ok": {
      const hb = typeof v.heartbeatMs === "number" && v.heartbeatMs >= 1000 ? v.heartbeatMs : 30_000;
      const mf = typeof v.maxFrameBytes === "number" && v.maxFrameBytes >= 4096 ? v.maxFrameBytes : 262_144;
      return { kind: "ok", desktopId: str("desktopId"), heartbeatMs: hb, maxFrameBytes: mf };
    }
    case "command": {
      const id = str("id");
      if (id.length === 0 || id.length > 64) throw new Error("Malformed(id)");
      const payload = (v.payload ?? {}) as Record<string, unknown>;
      return { kind: "command", id, name: str("name"), payload, deadlineMs: (v.deadlineMs as number) ?? null };
    }
    case "pong":
      return { kind: "pong" };
    case "revoked":
      return { kind: "revoked" };
    default:
      return { kind: "ignored" };
  }
}

/** `SessionStart::parse` + `auth_allowed` (protocol.rs). Throws like the daemon's `invalid_payload`. */
function rustParseSessionStart(p: Record<string, unknown>): void {
  const fail = (m: string) => {
    throw new Error(`invalid_payload: ${m}`);
  };
  if (typeof p.runId !== "string" || !isRunId(p.runId)) fail("runId");
  if (!["claude-code", "codex", "agy"].includes(String(p.agent))) fail("agent");
  if (typeof p.projectDir !== "string" || !p.projectDir || p.projectDir.length > 1024) fail("projectDir");
  if (typeof p.prompt !== "string" || !p.prompt || p.prompt.length > 100_000) fail("prompt");
  if (!["interactive", "scheduled"].includes(String(p.mode))) fail("mode");
  if (!["api_key", "local_login"].includes(String(p.auth))) fail("auth");
  const budget = p.budget as { maxSeconds?: unknown; maxTurns?: unknown } | undefined;
  if (!budget || typeof budget.maxSeconds !== "number" || budget.maxSeconds < 10 || budget.maxSeconds > 6 * 3600)
    fail("budget.maxSeconds");
  if (budget!.maxTurns !== undefined && budget!.maxTurns !== null) {
    if (typeof budget!.maxTurns !== "number" || budget!.maxTurns < 1 || budget!.maxTurns > 500) fail("budget.maxTurns");
  }
  const branch = String(p.branch ?? "");
  if (!isSafeRef(branch) || branch.includes("~") || branch.includes("^")) fail("branch");
  if (p.baseRef !== undefined && !isSafeRef(String(p.baseRef))) fail("baseRef");
  if (p.model !== undefined && p.model !== null) {
    const m = String(p.model);
    if (m.length > 100 || m.startsWith("-") || /\s/.test(m)) fail("model");
  }
  for (const key of Object.keys((p.secretEnv ?? {}) as Record<string, string>)) {
    const shape = /^[A-Z_][A-Z0-9_]*$/.test(key);
    if (!shape || FORBIDDEN_ENV.has(key) || key.startsWith("DYLD_") || key.startsWith("GIT_CONFIG"))
      fail("secretEnv key");
  }
  const allowed = p.auth === "api_key" || p.agent === "agy" || p.mode === "interactive";
  if (!allowed) fail("auth_not_allowed");
}

// ---- Rust daemon frame builders (sorted keys, as serde_json writes them) -------------------------

const rust = {
  helloAuth: (desktopId: string, signature: string, activeRuns: string[] = [], protocol = 1) =>
    `{"activeRuns":${JSON.stringify(activeRuns)},"appVersion":"0.1.0","desktopId":"${desktopId}","kind":"hello.auth","name":"MacBook Pro","protocol":${protocol},"signature":"${signature}","v":${protocol}}`,
  resultOk: (id: string, payloadJson: string, version = 1) =>
    `{"id":"${id}","kind":"result","ok":true,"payload":${payloadJson},"v":${version}}`,
  resultErr: (id: string, code: string, message: string) =>
    `{"error":{"code":"${code}","message":"${message}"},"id":"${id}","kind":"result","ok":false,"v":1}`,
  event: (name: string, payloadJson: string, at = 1765440000000, version = 1) =>
    `{"at":${at},"kind":"event","name":"${name}","payload":${payloadJson},"v":${version}}`,
  ping: '{"v":1,"kind":"ping"}',
};

// ---- Harness -----------------------------------------------------------------------------------

class CaptureSocket implements RelaySocket {
  att: RelaySocketAttachment | null = null;
  readonly frames: string[] = [];
  closed: { code: number; reason: string } | null = null;
  private waiters: Array<() => void> = [];
  send(text: string) {
    this.frames.push(text);
    for (const w of this.waiters.splice(0)) w();
  }
  close(code: number, reason: string) {
    this.closed = { code, reason };
    for (const w of this.waiters.splice(0)) w();
  }
  attachment() {
    return this.att;
  }
  setAttachment(v: RelaySocketAttachment) {
    this.att = v;
  }
  async next(pred: (f: RustRelayFrame) => boolean, timeoutMs = 3000): Promise<RustRelayFrame> {
    const end = Date.now() + timeoutMs;
    let seen = 0;
    for (;;) {
      for (; seen < this.frames.length; seen += 1) {
        const f = rustParseRelayFrame(this.frames[seen]!);
        if (f.kind === "command" || f.kind === "ok") {
          expect(JSON.parse(this.frames[seen]!).v).toBe(this.att?.protocol ?? 1);
        }
        if (pred(f)) {
          this.frames.splice(seen, 1);
          return f;
        }
      }
      if (Date.now() > end) throw new Error(`no matching relay frame in ${JSON.stringify(this.frames)}`);
      await new Promise<void>((r) => {
        this.waiters.push(r);
        setTimeout(r, 50);
      });
    }
  }
}

async function rustDeviceKey() {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const publicKey = bytesToBase64Url(
    new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer),
  );
  return {
    publicKey,
    async sign(message: string) {
      return bytesToBase64Url(
        new Uint8Array(
          await crypto.subtle.sign({ name: "Ed25519" }, pair.privateKey, new TextEncoder().encode(message)),
        ),
      );
    },
  };
}

function setup() {
  const sockets: CaptureSocket[] = [];
  const delivered: RelayRunEvent[] = [];
  const usage: unknown[] = [];
  const relay = new RelayCore({
    sql: fakeDoStorage().sql,
    sockets: () => sockets.filter((s) => !s.closed),
    lastPing: () => null,
    now: () => Date.now(),
    deliverToBot: async (_bot, e) => void delivered.push(e),
    recordUsage: async (snapshot) => void usage.push(snapshot),
    onDesktopOnline: async () => undefined,
    saveDevice: async () => undefined,
    verify: verifyEd25519,
    randomNonce,
  });
  return { relay, sockets, delivered, usage };
}

async function handshake(
  t: ReturnType<typeof setup>,
  opts: { protocol?: number; forge?: boolean; activeRuns?: string[] } = {},
) {
  const key = await rustDeviceKey();
  const desktopId = newDesktopId();
  expect(isDesktopId(desktopId)).toBe(true);
  expect(key.publicKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
  t.relay.registerDevice({
    desktopId,
    publicKey: key.publicKey,
    name: "MacBook Pro",
    platform: "macos",
    appVersion: "0.1.0",
  });
  const socket = new CaptureSocket();
  t.sockets.push(socket);
  t.relay.onOpen(socket, desktopId);
  const challenge = await socket.next((f) => f.kind === "challenge");
  if (challenge.kind !== "challenge") throw new Error("no challenge");
  expect(challenge.protocols).toEqual([1, 2]);
  const signer = opts.forge ? await rustDeviceKey() : key;
  const signature = await signer.sign(`duckbot-relay-v${opts.protocol ?? 1}\n${desktopId}\n${challenge.nonce}`);
  expect(signature).toMatch(/^[A-Za-z0-9_-]{86}$/);
  await t.relay.onMessage(socket, rust.helloAuth(desktopId, signature, opts.activeRuns, opts.protocol));
  return { socket, desktopId, key };
}

async function answer(socket: CaptureSocket, t: ReturnType<typeof setup>, name: string, payloadJson: string) {
  const cmd = await socket.next((f) => f.kind === "command" && f.name === name);
  if (cmd.kind !== "command") throw new Error("no command");
  await t.relay.onMessage(socket, rust.resultOk(cmd.id, payloadJson, socket.att?.protocol));
  return cmd;
}

describe("Rust daemon interoperability (frames exactly as the daemon emits them)", () => {
  it("runs both protocol versions on one relay without sending unreleased commands", async () => {
    const t = setup();
    for (const protocol of [1, 2]) {
      const { socket, desktopId } = await handshake(t, { protocol });
      expect(t.relay.getDesktop(desktopId)?.protocol).toBe(protocol);
      await answer(socket, t, "projects.list", '{"folders":[],"updatedAt":0}');
      const count = socket.frames.length;
      if (protocol === 1) {
        expect(await t.relay.command(desktopId, "agents.update", { agent: "codex" })).toMatchObject({
          ok: false,
          error: { code: "unknown_command" },
        });
        expect(await t.relay.command(desktopId, "folders.request", {})).toMatchObject({
          ok: false,
          error: { code: "unknown_command" },
        });
        expect(await t.relay.command(desktopId, "folders.remove", { path: "/project" })).toMatchObject({
          ok: false,
          error: { code: "unknown_command" },
        });
      }
      for (const name of [
        "view.start",
        "view.control",
        "view.end",
        "trust.revoke",
        "desktop.wake",
        "agents.install",
        "agents.signIn",
      ] as const) {
        expect(await t.relay.command(desktopId, name, {})).toMatchObject({
          ok: false,
          error: { code: protocol === 1 ? "unknown_command" : "command_disabled" },
        });
      }
      expect(socket.frames).toHaveLength(count);
      const runId = "run_version" + protocol;
      const begun = t.relay.startSession("user:bot", desktopId, { runId });
      await answer(socket, t, "session.start", JSON.stringify({ branch: "b", runId, worktree: "/w" }));
      expect(await begun).toMatchObject({ ok: true });
      await t.relay.onMessage(
        socket,
        rust.event(
          "session.done",
          JSON.stringify({
            runId,
            seq: 1,
            status: "succeeded",
            durationMs: 100,
            summary: "Done",
            branch: "b",
            exitCode: 0,
          }),
          undefined,
          protocol,
        ),
      );
      expect(t.delivered.at(-1)).toMatchObject({
        desktopId,
        name: "session.done",
        payload: { runId, status: "succeeded" },
      });
    }
  });

  it("shows a Linux server grant in Settings and makes it available to a Bot with a Vault key", async () => {
    const t = setup();
    const { socket, desktopId } = await handshake(t, { protocol: 2 });
    const path = "/srv/project";
    const folders = { canRemove: true, canRequest: false, folders: [], updatedAt: 0 };
    await answer(socket, t, "projects.list", JSON.stringify(folders));
    await answer(
      socket,
      t,
      "agents.detect",
      JSON.stringify({
        agents: [
          { agent: "claude-code", authMethods: ["api_key"], installed: true, login: "unknown", version: "9.9.9" },
        ],
      }),
    );
    const available = () => canChatOnDesktop(t.relay.getDesktop(desktopId), "claude-code", path, false);
    expect(available()).toBe(false);
    const changed = { ...folders, folders: [{ name: "project", path }], updatedAt: 1765440000123 };
    await t.relay.onMessage(socket, rust.event("folders.changed", JSON.stringify(changed), undefined, 2));
    await expect.poll(available).toBe(true);
    expect(t.relay.getDesktop(desktopId)).toMatchObject({
      canRemoveFolder: true,
      canRequestFolder: false,
      folders: changed.folders,
    });
    expect(canChatOnDesktop(t.relay.getDesktop(desktopId), "claude-code", path, true)).toBe(false);
    const removed = { ...folders, updatedAt: changed.updatedAt + 1 };
    await t.relay.onMessage(socket, rust.event("folders.changed", JSON.stringify(removed), undefined, 2));
    await expect.poll(available).toBe(false);
  });

  it("handshake: challenge, signed hello.auth, hello.ok, projects.list with updatedAt 0, ping/pong", async () => {
    const t = setup();
    const { socket, desktopId } = await handshake(t);
    const ok = await socket.next((f) => f.kind === "ok");
    expect(ok).toEqual({ kind: "ok", desktopId, heartbeatMs: 30_000, maxFrameBytes: 262_144 });
    // §4.2 step 4: the relay asks for the folder list. The daemon answers `updatedAt: 0` until
    // the list first changes; the `id` field of folders is not on the wire.
    await answer(
      socket,
      t,
      "projects.list",
      '{"folders":[{"name":"duckbot","path":"/Users/sam/Code/duckbot"}],"updatedAt":0}',
    );
    await expect.poll(() => t.relay.getDesktop(desktopId)?.folders.length).toBe(1);
    expect(t.relay.getDesktop(desktopId)).toMatchObject({ presence: "online", foldersUpdatedAt: expect.any(String) });
    // Heartbeat: the exact ping text gets the exact pong text.
    await t.relay.onMessage(socket, rust.ping);
    expect(socket.frames.at(-1)).toBe('{"v":1,"kind":"pong"}');
    // folders.changed event (service.rs `projects_payload`).
    await t.relay.onMessage(socket, rust.event("folders.changed", '{"folders":[],"updatedAt":1765440000123}'));
    await expect.poll(() => t.relay.getDesktop(desktopId)?.folders.length).toBe(0);
  });

  it("stores the numbers and the check time of usage.snapshot, and nothing else", async () => {
    const t = setup();
    const { socket, desktopId } = await handshake(t);
    // The daemon keeps events while it is offline, so a snapshot can arrive long after the check.
    const payload =
      '{"accountId":"private","agent":"codex","limits":[{"name":"5h","resetsAt":1765450000000,"token":"private","usedPercent":42.0}],"source":"app_server"}';
    await t.relay.onMessage(socket, rust.event("usage.snapshot", payload, 1765440000000));
    expect(t.usage).toEqual([
      {
        desktopId,
        agent: "codex",
        fiveHourPercent: 42,
        fiveHourResetsAt: new Date(1765450000000).toISOString(),
        sevenDayPercent: null,
        sevenDayResetsAt: null,
        checkedAt: new Date(1765440000000).toISOString(),
      },
    ]);
    // A Desktop clock that runs ahead cannot give a check time in the future.
    await t.relay.onMessage(socket, rust.event("usage.snapshot", payload, Date.now() + 3_600_000));
    expect(Date.parse((t.usage[1] as { checkedAt: string }).checkedAt)).toBeLessThanOrEqual(Date.now());
  });

  it("a signature from another key closes 4401; protocol 3 closes 4426", async () => {
    const t = setup();
    const { socket } = await handshake(t, { forge: true });
    expect(socket.closed?.code).toBe(4401);

    const t2 = setup();
    const key = await rustDeviceKey();
    const id = newDesktopId();
    t2.relay.registerDevice({
      desktopId: id,
      publicKey: key.publicKey,
      name: "Mac",
      platform: "macos",
      appVersion: "0.1.0",
    });
    const s2 = new CaptureSocket();
    t2.sockets.push(s2);
    t2.relay.onOpen(s2, id);
    const c = await s2.next((f) => f.kind === "challenge");
    const sig = await key.sign(`duckbot-relay-v1\n${id}\n${(c as { nonce: string }).nonce}`);
    await t2.relay.onMessage(s2, rust.helloAuth(id, sig, [], 3));
    expect(s2.closed?.code).toBe(4426);
  });

  it("stops an active Run of a Bot that was deleted while the Desktop was offline", async () => {
    const t = setup();
    const { socket } = await handshake(t, { activeRuns: ["run_deleted"] });
    const cancel = await socket.next((f) => f.kind === "command" && f.name === "session.cancel");
    expect(cancel).toMatchObject({ payload: { runId: "run_deleted", reason: "revoked" } });
  });

  it("forgets a deleted Bot only after an online Desktop answers", async () => {
    const t = setup();
    const { socket, desktopId } = await handshake(t);
    for (const [bot, runId] of [
      ["user_1:bot_1", "run_a"],
      ["user_1:bot_10", "run_b"],
    ] as const) {
      const begun = t.relay.startSession(bot, desktopId, { runId });
      await answer(socket, t, "session.start", `{"branch":"b","runId":"${runId}","worktree":"/w"}`);
      expect(await begun).toMatchObject({ ok: true });
    }

    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const silent = t.relay.forgetBot("user_1:bot_1");
    vi.advanceTimersByTime(60_000);
    vi.useRealTimers();
    await expect(silent).rejects.toThrow("did not answer");

    socket.frames.length = 0;
    const forgotten = t.relay.forgetBot("user_1:bot_1");
    const cancel = await answer(socket, t, "session.cancel", '{"stopped":["run_a"]}');
    expect(cancel).toMatchObject({ payload: { runId: "run_a", reason: "revoked" } });
    await forgotten;
    expect(await t.relay.cancelRun("run_a", "user")).toEqual({ ok: true, payload: { stopped: [] } });
    // The Run of a different Bot is still there.
    const other = t.relay.cancelRun("run_b", "user");
    await answer(socket, t, "session.cancel", '{"stopped":["run_b"]}');
    expect(await other).toMatchObject({ ok: true });
  });

  it("keeps the last confirmed version after timeout and needs a fresh revision to retry", async () => {
    const t = setup();
    const { socket, desktopId } = await handshake(t, { protocol: 2 });
    const installed = JSON.stringify({
      agents: [
        {
          agent: "codex",
          installed: true,
          login: "signed_in",
          authMethods: [],
          version: "1.0.0",
          latestVersion: "1.1.0",
        },
      ],
    });
    await answer(socket, t, "agents.detect", installed);
    expect(setup().relay.updateAgent(desktopId, "codex", 0)).toBe(false);
    vi.useFakeTimers();
    try {
      expect(t.relay.updateAgent(desktopId, "codex", 0)).toBe(true);
      // The socket stays online while the updater fails to answer.
      await vi.advanceTimersByTimeAsync(75000);
      await t.relay.onMessage(socket, '{"v":1,"kind":"ping"}');
      await vi.advanceTimersByTimeAsync(60001);
      expect(t.relay.getDesktop(desktopId)?.agents[0]).toMatchObject({
        updateState: "failed",
        version: "1.0.0",
        updateRevision: 1,
      });
      t.relay.updateAgent(desktopId, "codex", 0);
      expect(socket.frames.filter((f) => f.includes("agents.update"))).toHaveLength(1);
      await answer(socket, t, "agents.update", '{"version":"1.1.0"}');
      expect(t.relay.getDesktop(desktopId)?.agents[0]?.updateState).toBe("failed");
      expect(t.relay.updateAgent(desktopId, "codex", 1)).toBe(true);
      await answer(socket, t, "agents.update", '{"version":"0.9.0"}');
      expect(t.relay.getDesktop(desktopId)?.agents[0]).toMatchObject({ updateState: "failed", version: "1.0.0" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("queues one update behind a Run and excludes new Runs until a verified reply", async () => {
    const t = setup();
    const { socket, desktopId } = await handshake(t, { protocol: 2 });
    await answer(
      socket,
      t,
      "agents.detect",
      JSON.stringify({
        agents: [
          {
            agent: "codex",
            installed: true,
            login: "signed_in",
            authMethods: [],
            version: "1.0.0",
            latestVersion: "1.1.0",
          },
        ],
      }),
    );
    const first = t.relay.startSession("user:bot", desktopId, { runId: "run_first", agent: "codex" });
    expect(t.relay.updateAgent(desktopId, "codex", 0)).toBe(true);
    expect(t.relay.updateAgent(desktopId, "codex", 0)).toBe(true);
    expect(t.relay.getDesktop(desktopId)?.agents[0]?.updateState).toBe("waiting");
    await answer(socket, t, "session.start", JSON.stringify({ runId: "run_first", branch: "b", worktree: "/w" }));
    await first;
    await t.relay.onMessage(
      socket,
      rust.event(
        "session.done",
        JSON.stringify({
          runId: "run_first",
          seq: 1,
          status: "succeeded",
          durationMs: 100,
          summary: "Done",
          branch: "b",
          exitCode: 0,
        }),
        undefined,
        2,
      ),
    );
    expect(t.relay.getDesktop(desktopId)?.agents[0]?.updateState).toBe("updating");
    expect(await t.relay.startSession("user:bot", desktopId, { runId: "run_next", agent: "codex" })).toMatchObject({
      ok: false,
      error: { code: "session_busy" },
    });
    const cmd = await answer(socket, t, "agents.update", '{"version":"1.1.0"}');
    expect(cmd.payload).toEqual({ agent: "codex" });
    expect(socket.frames.some((f) => f.includes("agents.update"))).toBe(false);
    expect(t.relay.getDesktop(desktopId)?.agents[0]?.version).toBe("1.1.0");
  });

  it("starts a waiting update on the next check when its Run ended without an event", async () => {
    const t = setup();
    const { socket, desktopId } = await handshake(t, { protocol: 2 });
    const installed = JSON.stringify({
      agents: [
        {
          agent: "codex",
          installed: true,
          login: "signed_in",
          authMethods: [],
          version: "1.0.0",
          latestVersion: "1.1.0",
        },
      ],
    });
    await answer(socket, t, "agents.detect", installed);
    const first = t.relay.startSession("user:bot", desktopId, { runId: "run_first", agent: "codex" });
    await answer(socket, t, "session.start", JSON.stringify({ runId: "run_first", branch: "b", worktree: "/w" }));
    await first;
    t.relay.updateAgent(desktopId, "codex", 0);
    vi.useFakeTimers();
    try {
      // The Desktop does not answer Stop. The relay ends the Run itself.
      const stop = t.relay.cancelRun("run_first", "user");
      await vi.advanceTimersByTimeAsync(5001);
      expect(await stop).toMatchObject({ ok: false });
    } finally {
      vi.useRealTimers();
    }
    expect(t.relay.getDesktop(desktopId)?.agents[0]?.updateState).toBe("waiting");
    const check = t.relay.detect(desktopId);
    await answer(socket, t, "agents.detect", installed);
    await check;
    expect(t.relay.getDesktop(desktopId)?.agents[0]?.updateState).toBe("updating");
  });

  it("agents.detect result as agents.rs serializes it (no `version` when not installed)", async () => {
    const t = setup();
    const { socket, desktopId } = await handshake(t);
    const payload =
      '{"agents":[{"agent":"claude-code","authMethods":["local_login","api_key"],"installed":true,"login":"signed_in","version":"2.1.345"},{"agent":"codex","authMethods":["api_key"],"installed":true,"login":"signed_out","version":"0.80.0"},{"agent":"agy","authMethods":[],"installed":false,"login":"unknown"}]}';
    // The relay runs `agents.detect` once after `hello.ok`, then again on request.
    await answer(socket, t, "agents.detect", payload);
    const detect = t.relay.detect(desktopId);
    await answer(socket, t, "agents.detect", payload);
    expect(await detect).toMatchObject({ ok: true });
    expect(t.relay.getDesktop(desktopId)!.agents.map((a) => [a.agent, a.installed, a.login])).toEqual([
      ["claude-code", true, "signed_in"],
      ["codex", true, "signed_out"],
      ["agy", false, "unknown"],
    ]);
  });

  it("session.start payload passes the daemon's own validation; runner.rs results and events reach the Bot", async () => {
    const t = setup();
    const { socket, desktopId } = await handshake(t);
    const runId = `run_${crypto.randomUUID().replace(/-/g, "")}`;
    const started = t.relay.startSession("user_1:bot_1", desktopId, {
      runId,
      agent: "claude-code",
      projectDir: "/Users/sam/Code/duckbot",
      prompt: "Fix the failing session tests",
      mode: "interactive",
      auth: "api_key",
      secretEnv: { ANTHROPIC_API_KEY: "sk-ant-test" },
      budget: { maxSeconds: 1800 },
      branch: `duckbot/${runId}`,
      baseRef: "HEAD",
    });
    const cmd = await socket.next((f) => f.kind === "command" && f.name === "session.start");
    if (cmd.kind !== "command") throw new Error();
    expect(() => rustParseSessionStart(cmd.payload)).not.toThrow();
    expect(cmd.deadlineMs).toBe(15_000);
    const wt = `/Users/sam/Code/duckbot/.duckbot/worktrees/${runId}`;
    await t.relay.onMessage(
      socket,
      rust.resultOk(
        cmd.id,
        `{"agent":"claude-code","auth":"api_key","branch":"duckbot/${runId}","runId":"${runId}","worktree":"${wt}"}`,
      ),
    );
    expect(await started).toMatchObject({ ok: true, payload: { runId, worktree: wt, branch: `duckbot/${runId}` } });

    // runner.rs: metadata first, then text, a permission, then done.
    await t.relay.onMessage(
      socket,
      rust.event(
        "session.event",
        `{"data":{"agent":"claude-code","auth":"api_key","branch":"duckbot/${runId}","mode":"interactive","worktree":"${wt}"},"runId":"${runId}","seq":1,"type":"status"}`,
      ),
    );
    await t.relay.onMessage(
      socket,
      rust.event(
        "session.event",
        `{"data":{"type":"assistant"},"runId":"${runId}","seq":2,"text":"Reading the project","type":"text"}`,
      ),
    );
    await t.relay.onMessage(
      socket,
      rust.event(
        "session.permission",
        `{"command":"pnpm test","detail":"pnpm test","folder":"/Users/sam/Code/duckbot/app","requestId":"perm_1","runId":"${runId}","seq":3,"summary":"Run the test suite","tool":"Bash"}`,
      ),
    );
    await t.relay.onMessage(
      socket,
      rust.event(
        "session.done",
        `{"branch":"duckbot/${runId}","commit":"3f2a9c1","durationMs":42000,"exitCode":0,"runId":"${runId}","seq":4,"status":"succeeded","summary":"Done"}`,
      ),
    );
    expect(t.delivered.map((e) => [e.name, (e.payload as { seq: number }).seq])).toEqual([
      ["session.event", 1],
      ["session.event", 2],
      ["session.permission", 3],
      ["session.done", 4],
    ]);

    expect(t.delivered[2]!.payload).toMatchObject({ command: "pnpm test", folder: "/Users/sam/Code/duckbot/app" });

    // session.input permission: the daemon answers `{"accepted":true}`.
    const input = t.relay.sessionInput(desktopId, {
      runId,
      type: "permission",
      requestId: "perm_1",
      decision: "allow",
    });
    await answer(socket, t, "session.input", '{"accepted":true}');
    expect(await input).toMatchObject({ ok: true });
  });

  it("Codex follow-up input is refused by the daemon with invalid_payload, and the relay passes the code on", async () => {
    const t = setup();
    const { socket, desktopId } = await handshake(t);
    const res = t.relay.sessionInput(desktopId, { runId: "run_abc", type: "message", text: "also fix lint" });
    const cmd = await socket.next((f) => f.kind === "command" && f.name === "session.input");
    await t.relay.onMessage(
      socket,
      rust.resultErr(
        (cmd as { id: string }).id,
        "invalid_payload",
        "this Coding Agent mode does not take follow-up messages",
      ),
    );
    expect(await res).toMatchObject({ ok: false, error: { code: "invalid_payload" } });
  });

  it("Kill switch: session.cancel per Run, answered with {stopped} as soon as signals go out", async () => {
    const t = setup();
    const { socket, desktopId } = await handshake(t);
    const runId = "run_killswitch01";
    const started = t.relay.startSession("user_1:bot_1", desktopId, {
      runId,
      agent: "codex",
      projectDir: "/Users/sam/Code/duckbot",
      prompt: "Run the tests",
      mode: "scheduled",
      auth: "api_key",
      secretEnv: { OPENAI_API_KEY: "sk-test" },
      budget: { maxSeconds: 600 },
      branch: `duckbot/${runId}`,
    });
    const start = await socket.next((f) => f.kind === "command" && f.name === "session.start");
    if (start.kind !== "command") throw new Error();
    expect(() => rustParseSessionStart(start.payload)).not.toThrow();
    await t.relay.onMessage(
      socket,
      rust.resultOk(
        start.id,
        `{"agent":"codex","auth":"api_key","branch":"duckbot/${runId}","runId":"${runId}","worktree":"/w/${runId}"}`,
      ),
    );
    await started;

    const t0 = Date.now();
    const cancel = t.relay.cancelAll(null, "pause_all");
    const cmd = await socket.next((f) => f.kind === "command" && f.name === "session.cancel");
    if (cmd.kind !== "command") throw new Error();
    expect(cmd.payload).toEqual({ runId, reason: "pause_all" });
    await t.relay.onMessage(socket, rust.resultOk(cmd.id, `{"stopped":["${runId}"]}`));
    expect(await cancel).toEqual({ stopped: [runId] });
    expect(Date.now() - t0).toBeLessThan(5000);
    // session.done follows (service.rs); the relay delivers it to the Bot.
    await t.relay.onMessage(
      socket,
      rust.event(
        "session.done",
        `{"branch":"duckbot/${runId}","durationMs":1200,"exitCode":143,"runId":"${runId}","seq":1,"status":"cancelled"}`,
      ),
    );
    expect(t.delivered.at(-1)).toMatchObject({ name: "session.done", payload: { status: "cancelled" } });
  });

  it("unknown command gets unknown_command; revoke sends the exact revoked frame and 4403", async () => {
    const t = setup();
    const { socket, desktopId } = await handshake(t);
    const r = t.relay.command(desktopId, "shell.exec" as never, {});
    expect(socket.frames.some((f) => f.includes("shell.exec"))).toBe(false);
    expect(await r).toMatchObject({ ok: false, error: { code: "unknown_command" } });

    await t.relay.revoke(desktopId);
    expect(socket.frames).toContain('{"v":1,"kind":"revoked"}');
    expect(socket.closed?.code).toBe(4403);
  });
});
