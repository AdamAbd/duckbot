import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdirSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  BRIDGE_PING_FRAME,
  bridgeChallengeMessage,
  type AllowedFolder,
  type CodingAgent,
  type DesktopView,
  type DetectedAgent,
  type PairingStartResponse,
} from "@duckbot/domain";
import { parseVendorLine } from "../../coding/vendors";
import { bytesToBase64Url } from "../../relay/relay-core";
import { FAKE_CLI_DIR } from "./fake-instabox";

/**
 * Fake Desktop daemon (Node) speaking bridge-protocol.md v1, for unit tests and E2E. It is a
 * stand-in for the Rust daemon in `packages/bridge/src`, not a copy of it, but it
 * follows that daemon's observable behavior (protocol Changes 2026-12-11):
 * - vendor invocations of `vendors.rs` (Claude stream-json in and out with `can_use_tool`
 *   control requests, Codex `exec --json ... -` with the prompt on stdin, `agy` stream-json);
 * - `session.start` result `{ runId, worktree, branch, agent, auth }` and a first
 *   `session.event` `status` with `data: { agent, auth, mode, branch, worktree }`;
 * - permission request ids `perm_<n>`; Codex and `agy` take no `session.input`;
 * - `session.cancel` answers when stop signals go out, `session.done` follows;
 * - `projects.list.updatedAt` is 0 until the folder list first changes;
 * - clean child env plus `USER`, `LOGNAME`, `GIT_CONFIG_*` (empty hooks dir), `GIT_TERMINAL_PROMPT=0`.
 * Sessions spawn the fake Coding Agent CLIs (`../fake-cli`) in a real git worktree inside an
 * allowed folder.
 *
 * Transport: `connect(url)` uses the global WebSocket (Node 22+). Unit tests can pass any
 * `FakeTransport` to `attach()` instead (in-process relay).
 */

export interface FakeTransport {
  send(text: string): void;
  close(code?: number, reason?: string): void;
}

export interface FakeDaemonOptions {
  platform?: DesktopView["platform"];
  protocol?: 1 | 2;
  capabilities?: DesktopView["capabilities"];
  name?: string;
  folders?: AllowedFolder[];
  agents?: DetectedAgent[];
  update?: (agent: DetectedAgent) => Promise<boolean>;
  appVersion?: string;
  /** Override where fake CLIs live (default: the harness fake CLIs). */
  cliDir?: string;
  /** Extra child env (FAKE_CLI_DELAY_MS, FAKE_CLI_LOG). */
  childEnv?: Record<string, string>;
  /** Heartbeat interval for `connect()` (ms). */
  pingMs?: number;
}

interface Session {
  child: ChildProcess;
  agent: CodingAgent;
  /** Open permission requests: `perm_<n>` -> vendor request id and tool input. */
  pending: Map<string, { vendorId: string; input: unknown }>;
  permCounter: number;
  /** Claude turns still open (initial prompt + follow-ups). stdin closes at 0. */
  openTurns: number;
  seq: number;
  worktree: string;
  branch: string;
  projectDir: string;
  startedAt: number;
  cancelled: boolean;
  result: { ok: boolean; summary: string } | null;
  ended: boolean;
}

const DEFAULT_AGENTS: DetectedAgent[] = [
  {
    agent: "claude-code",
    installed: true,
    version: "2.1.3",
    login: "signed_in",
    authMethods: ["local_login", "api_key"],
  },
  { agent: "codex", installed: true, version: "0.80.0", login: "signed_in", authMethods: ["local_login", "api_key"] },
  { agent: "agy", installed: true, version: "1.0.0", login: "signed_in", authMethods: ["local_login"] },
];

export class FakeDaemon {
  desktopId: string | null = null;
  publicKey = "";
  private privateKey: CryptoKey | null = null;
  private transport: FakeTransport | null = null;
  private readonly sessions = new Map<string, Session>();
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  /** Every frame received (for assertions). */
  readonly received: Array<Record<string, unknown>> = [];
  /** Every frame sent. */
  readonly sent: Array<Record<string, unknown>> = [];
  /** Env var NAMES of every spawned session (never values). */
  readonly sessionOptions: { model: unknown; effort: unknown; exactEffort?: unknown; speed?: unknown }[] = [];
  readonly sessionEnvNames: string[][] = [];
  readonly closes: Array<{ code: number; reason: string }> = [];
  private helloOk: (() => void) | null = null;
  private helloFail: ((e: Error) => void) | null = null;
  folders: AllowedFolder[];
  agents: DetectedAgent[];
  /** Simulate a slow `session.cancel` (ms) for kill switch tests. */
  cancelDelayMs = 0;
  /** Sign the challenge with a wrong key (bad_signature test). */
  forgeSignature = false;
  /** Report permission prompts as actions that stay in the Run folder. */
  contained = false;
  /** Act as a Desktop app that does not send `command` and `folder`. */
  oldApp = false;
  /** Folder of the next permission prompts, when it is not the Run folder. */
  promptFolder: string | null = null;
  /** `projects.list.updatedAt`: 0 until the folder list first changes (like the Rust daemon). */
  foldersUpdatedAt = 0;

  constructor(private readonly o: FakeDaemonOptions = {}) {
    this.folders = o.folders ?? [];
    this.agents = o.agents ?? DEFAULT_AGENTS;
  }

  async generateKey(): Promise<string> {
    const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
    this.privateKey = pair.privateKey;
    this.publicKey = bytesToBase64Url(
      new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer),
    );
    return this.publicKey;
  }

  pairingBody() {
    return {
      publicKey: this.publicKey,
      name: this.o.name ?? "MacBook Pro",
      platform: this.o.platform ?? "macos",
      appVersion: this.o.appVersion ?? "0.3.0",
    };
  }

  /** Code Pairing (§3.3): start, then poll until confirmed on web. */
  async startPairing(apiUrl: string): Promise<PairingStartResponse> {
    if (!this.privateKey) await this.generateKey();
    const res = await fetch(`${apiUrl}/api/desktops/pairing`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(this.pairingBody()),
    });
    if (!res.ok) throw new Error(`pairing start failed ${res.status}`);
    return (await res.json()) as PairingStartResponse;
  }

  async pollPairing(apiUrl: string, pairingId: string, timeoutMs = 10_000): Promise<string> {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const res = await fetch(`${apiUrl}/api/desktops/pairing/${pairingId}`);
      const body = (await res.json()) as { status: string; desktopId?: string };
      if (body.status === "paired" && body.desktopId) return (this.desktopId = body.desktopId);
      if (body.status === "expired") throw new Error("pairing expired");
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error("pairing timed out");
  }

  /** Automatic Pairing (§3.2) with the Desktop session bearer token. */
  async pairAuto(apiUrl: string, bearer: string): Promise<string> {
    if (!this.privateKey) await this.generateKey();
    const res = await fetch(`${apiUrl}/api/desktops`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${bearer}` },
      body: JSON.stringify(this.pairingBody()),
    });
    if (!res.ok) throw new Error(`auto pairing failed ${res.status}`);
    this.desktopId = ((await res.json()) as { desktopId: string }).desktopId;
    return this.desktopId;
  }

  /** Connect over a real WebSocket and finish the handshake. */
  async connect(apiUrl: string): Promise<void> {
    const wsUrl = `${apiUrl.replace(/^http/, "ws")}/api/desktops/${this.desktopId}/relay`;
    const ws = new WebSocket(wsUrl);
    const ready = this.waitHello();
    ws.addEventListener("message", (e) => void this.onFrame(String(e.data)));
    ws.addEventListener("close", (e) => {
      this.closes.push({ code: e.code, reason: e.reason });
      this.helloFail?.(new Error(`closed ${e.code} ${e.reason}`));
      this.stopPing();
    });
    ws.addEventListener("error", () => this.helloFail?.(new Error("socket error")));
    this.transport = { send: (t) => ws.send(t), close: (c, r) => ws.close(c, r) };
    await ready;
    this.pingTimer = setInterval(() => {
      try {
        ws.send(BRIDGE_PING_FRAME);
      } catch {
        this.stopPing();
      }
    }, this.o.pingMs ?? 20_000);
  }

  /** In-process transport (unit tests). Returns the handler for relay -> daemon frames. */
  attach(transport: FakeTransport): (text: string) => Promise<void> {
    this.transport = transport;
    return (text) => this.onFrame(text);
  }

  waitHello(): Promise<void> {
    return new Promise((resolveHello, reject) => {
      this.helloOk = resolveHello;
      this.helloFail = reject;
    });
  }

  private stopPing() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  close(): void {
    this.stopPing();
    for (const s of this.sessions.values()) if (!s.ended) s.child.kill("SIGKILL");
    this.transport?.close(1000, "bye");
    this.transport = null;
  }

  private send(frame: Record<string, unknown>): void {
    this.sent.push(frame);
    this.transport?.send(JSON.stringify(frame));
  }

  event(name: string, payload: Record<string, unknown>): void {
    this.send({ v: this.o.protocol ?? 1, kind: "event", name, payload, at: Date.now() });
  }

  /** Mac goes to sleep / wakes. */
  presence(state: "online" | "asleep"): void {
    this.event("presence.update", { state });
  }

  usage(agent: CodingAgent, fiveHour: number, sevenDay: number): void {
    this.event("usage.snapshot", {
      agent,
      source: "statusline",
      limits: [
        { name: "5h", usedPercent: fiveHour, resetsAt: Date.now() + 3_600_000 },
        { name: "7d", usedPercent: sevenDay, resetsAt: Date.now() + 86_400_000 },
      ],
    });
  }

  setFolders(folders: AllowedFolder[]): void {
    this.folders = folders;
    this.foldersUpdatedAt = Date.now();
    this.event("folders.changed", { folders, updatedAt: this.foldersUpdatedAt });
  }

  /** Tray "Stop all". */
  async trayStopAll(): Promise<string[]> {
    const ids = [...this.sessions.entries()].filter(([, s]) => !s.ended).map(([id]) => id);
    for (const id of ids) this.kill(id);
    this.event("sessions.stopped", { runIds: ids, by: "tray" });
    return ids;
  }

  activeRuns(): string[] {
    return [...this.sessions.entries()].filter(([, s]) => !s.ended).map(([id]) => id);
  }

  private async onFrame(text: string): Promise<void> {
    const frame = JSON.parse(text) as Record<string, unknown>;
    this.received.push(frame);
    if (frame.kind === "hello.challenge") {
      const message = bridgeChallengeMessage(this.desktopId!, String(frame.nonce), this.o.protocol);
      let key = this.privateKey!;
      if (this.forgeSignature) {
        key = ((await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair)
          .privateKey;
      }
      const sig = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, key, new TextEncoder().encode(message)));
      this.send({
        v: this.o.protocol ?? 1,
        kind: "hello.auth",
        platform: this.o.platform,
        capabilities: this.o.capabilities,
        desktopId: this.desktopId,
        signature: bytesToBase64Url(sig),
        protocol: this.o.protocol ?? 1,
        appVersion: this.o.appVersion ?? "0.3.0",
        name: this.o.name ?? "MacBook Pro",
        activeRuns: this.activeRuns(),
      });
      return;
    }
    if (frame.kind === "hello.ok") {
      this.helloOk?.();
      this.helloOk = null;
      return;
    }
    if (frame.kind === "command") {
      const id = String(frame.id);
      try {
        const payload = await this.command(String(frame.name), (frame.payload ?? {}) as Record<string, unknown>);
        this.send({ v: this.o.protocol ?? 1, kind: "result", id, ok: true, payload });
      } catch (error) {
        const e = error as Error & { code?: string };
        this.send({
          v: this.o.protocol ?? 1,
          kind: "result",
          id,
          ok: false,
          error: { code: e.code ?? "internal", message: e.message },
        });
      }
    }
  }

  private fail(code: string, message: string): never {
    throw Object.assign(new Error(message), { code });
  }

  private canonical(path: string): string {
    try {
      return realpathSync(path);
    } catch {
      return resolve(path);
    }
  }

  private allowed(projectDir: string): boolean {
    const dir = this.canonical(projectDir);
    return this.folders.some((f) => {
      const base = this.canonical(f.path);
      return dir === base || dir.startsWith(`${base}/`);
    });
  }

  private async command(name: string, p: Record<string, unknown>): Promise<unknown> {
    switch (name) {
      case "agents.update": {
        const item = this.agents.find((a) => a.agent === p.agent);
        if (!item?.latestVersion || !(await this.o.update?.(item))) this.fail("internal", "Update failed");
        item.version = item.latestVersion;
        delete item.latestVersion;
        return { version: item.version };
      }
      case "agents.detect":
        return { agents: this.agents };
      case "folders.request":
        return { canRequest: true, canRemove: true, folders: this.folders, updatedAt: this.foldersUpdatedAt };
      case "folders.remove":
        this.setFolders(this.folders.filter((f) => f.path !== p.path));
        return { canRemove: true, folders: this.folders, updatedAt: this.foldersUpdatedAt };
      case "projects.list":
        return {
          canRequest: this.o.protocol === 2,
          canRemove: this.o.protocol === 2,
          folders: this.folders,
          updatedAt: this.foldersUpdatedAt,
        };
      case "session.start":
        return this.start(p);
      case "session.input": {
        const s = this.sessions.get(String(p.runId));
        if (!s || s.ended) this.fail("session_not_found", "no active Run with this runId");
        if (p.type === "permission") {
          const pending = s.pending.get(String(p.requestId));
          if (!pending) this.fail("request_not_found", "no open permission request with this requestId");
          if (s.agent !== "claude-code") this.fail("internal", "this Coding Agent has no permission channel");
          s.pending.delete(String(p.requestId));
          const response =
            p.decision === "allow"
              ? { behavior: "allow", updatedInput: pending.input }
              : p.decision === "deny"
                ? { behavior: "deny", message: "The User denied this action in Duck Bot." }
                : { behavior: "deny", message: "The User stopped this Run in Duck Bot.", interrupt: true };
          s.child.stdin?.write(
            `${JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: pending.vendorId, response } })}\n`,
          );
        } else {
          if (s.agent !== "claude-code")
            this.fail("invalid_payload", "this Coding Agent mode does not take follow-up messages");
          s.openTurns += 1;
          s.child.stdin?.write(
            `${JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text: p.text }] } })}\n`,
          );
        }
        return { accepted: true };
      }
      case "session.cancel": {
        if (this.cancelDelayMs) await new Promise((r) => setTimeout(r, this.cancelDelayMs));
        // Signal now and answer at once; `session.done` (`cancelled`) follows per Run.
        const ids = p.all
          ? this.activeRuns()
          : [String(p.runId)].filter((id) => this.sessions.get(id)?.ended === false);
        for (const id of ids) this.kill(id);
        return { stopped: ids };
      }
      default:
        this.fail("unknown_command", "Unknown command");
    }
  }

  private kill(runId: string): void {
    const s = this.sessions.get(runId);
    if (!s || s.ended) return;
    s.cancelled = true;
    s.child.kill("SIGTERM");
    setTimeout(() => {
      if (!s.ended) s.child.kill("SIGKILL");
    }, 3000).unref?.();
  }

  private start(p: Record<string, unknown>): unknown {
    const runId = String(p.runId);
    const agent = p.agent as CodingAgent;
    const projectDir = String(p.projectDir);
    if (!this.allowed(projectDir)) this.fail("folder_not_allowed", "Folder not allowed");
    const detected = this.agents.find((a) => a.agent === agent);
    if (!detected?.installed) this.fail("agent_not_installed", "Not installed");
    if (p.auth === "local_login" && detected.login === "signed_out") this.fail("agent_not_signed_in", "Signed out");
    const git = (args: string[], cwd: string) =>
      spawnSync("git", ["-c", "user.name=Duck Bot", "-c", "user.email=bot@duckbot.local", ...args], {
        cwd,
        encoding: "utf8",
      });
    if (git(["rev-parse", "--git-dir"], projectDir).status !== 0) this.fail("not_a_git_repo", "Not a git repository");
    const branch = String(p.branch);
    const worktree = join(projectDir, ".duckbot", "worktrees", runId);
    const add = git(["worktree", "add", "-q", "-b", branch, worktree, String(p.baseRef ?? "HEAD")], projectDir);
    if (add.status !== 0) this.fail("internal", "Worktree failed");
    const secretEnv = (p.secretEnv ?? {}) as Record<string, string>;
    // Clean env like the Rust daemon: no inherited User shell environment, plus the per-Run
    // values. Repo hooks are off (`core.hooksPath` = an empty directory).
    const hooks = join(projectDir, ".duckbot", "hooks");
    mkdirSync(hooks, { recursive: true });
    const env: Record<string, string> = {
      PATH: `${this.o.cliDir ?? FAKE_CLI_DIR}:${process.env.PATH ?? ""}`,
      HOME: worktree,
      LANG: "C.UTF-8",
      USER: process.env.USER ?? "duckbot",
      LOGNAME: process.env.LOGNAME ?? process.env.USER ?? "duckbot",
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "core.hooksPath",
      GIT_CONFIG_VALUE_0: hooks,
      GIT_TERMINAL_PROMPT: "0",
      ...this.o.childEnv,
      ...secretEnv,
    };
    const { model, effort, exactEffort, speed } = p;
    this.sessionOptions.push({ model, effort, ...(exactEffort ? { exactEffort } : {}), ...(speed ? { speed } : {}) });
    this.sessionEnvNames.push(
      Object.keys(env).filter((k) => /KEY|TOKEN|SECRET/.test(k) && !k.startsWith("GIT_CONFIG")),
    );
    const inv = desktopInvocation(
      agent,
      String(p.prompt),
      p.mode === "scheduled",
      typeof p.model === "string" ? p.model : null,
    );
    const child = spawn(inv.binary, inv.args, { cwd: worktree, env, stdio: ["pipe", "pipe", "pipe"] });
    for (const line of inv.stdin) child.stdin!.write(`${line}\n`);
    if (inv.closeStdin) child.stdin!.end();
    child.stdin!.on("error", () => undefined);
    const session: Session = {
      child,
      agent,
      pending: new Map(),
      permCounter: 0,
      openTurns: 1,
      seq: 0,
      worktree,
      branch,
      projectDir,
      startedAt: Date.now(),
      cancelled: false,
      result: null,
      ended: false,
    };
    this.sessions.set(runId, session);
    // Run metadata first (Rust runner: `status` with `data`).
    session.seq += 1;
    this.event("session.event", {
      runId,
      seq: session.seq,
      type: "status",
      data: { agent, auth: p.auth, mode: p.mode, branch, worktree },
    });
    let buffer = "";
    child.stdout!.on("data", (d: Buffer) => {
      buffer += d.toString("utf8");
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) this.emitLine(runId, session, line);
    });
    child.stderr!.on("data", (d: Buffer) => {
      session.seq += 1;
      this.event("session.event", { runId, seq: session.seq, type: "stderr", text: d.toString("utf8").slice(0, 2000) });
    });
    child.on("close", (code) => {
      if (buffer) this.emitLine(runId, session, buffer);
      session.ended = true;
      git(["add", "-A", "--", ".", ":!.duckbot"], worktree);
      git(["commit", "-q", "-m", `Duck Bot Run ${runId}`], worktree);
      const commit = git(["rev-parse", "--short", "HEAD"], worktree).stdout.trim();
      session.seq += 1;
      const status = session.cancelled
        ? "cancelled"
        : code === 0 && (session.result?.ok ?? true)
          ? "succeeded"
          : "failed";
      this.event("session.done", {
        runId,
        status,
        branch,
        durationMs: Date.now() - session.startedAt,
        ...(commit ? { commit } : {}),
        ...(typeof code === "number" ? { exitCode: code } : {}),
        ...(session.result?.summary ? { summary: session.result.summary } : {}),
        seq: session.seq,
      });
    });
    return { runId, worktree, branch, agent, auth: p.auth };
  }

  private emitLine(runId: string, s: Session, line: string): void {
    for (const ev of parseVendorLine(s.agent, line)) {
      if (ev.result) {
        s.result = ev.result;
        // Claude keeps reading stdin: end the session when no follow-up is queued.
        if (s.agent === "claude-code") {
          s.openTurns -= 1;
          if (s.openTurns <= 0) s.child.stdin?.end();
        }
        continue;
      }
      s.seq += 1;
      if (ev.permission) {
        s.permCounter += 1;
        const requestId = `perm_${s.permCounter}`;
        s.pending.set(requestId, {
          vendorId: ev.vendorRequest?.id ?? ev.permission.requestId,
          input: ev.vendorRequest?.input ?? {},
        });
        this.event("session.permission", {
          runId,
          seq: s.seq,
          requestId,
          tool: ev.permission.tool,
          summary: ev.permission.summary,
          ...(ev.permission.detail ? { detail: ev.permission.detail } : {}),
          ...(!this.oldApp && ev.permission.command ? { command: ev.permission.command } : {}),
          ...(!this.oldApp && ev.permission.input ? { input: ev.permission.input } : {}),
          ...(!this.oldApp && this.promptFolder ? { folder: this.promptFolder } : {}),
          ...(this.contained ? { contained: true } : {}),
        });
      } else if (ev.text !== undefined || ev.tool) {
        this.event("session.event", {
          runId,
          seq: s.seq,
          type: ev.type,
          ...(ev.text !== undefined ? { text: ev.text } : {}),
          ...(ev.tool ? { tool: ev.tool } : {}),
        });
      } else {
        s.seq -= 1;
      }
    }
  }
}

/** Vendor invocation exactly as `packages/bridge/src/vendors.rs` builds it. */
export function desktopInvocation(
  agent: CodingAgent,
  prompt: string,
  scheduled = false,
  model: string | null = null,
): { binary: string; args: string[]; stdin: string[]; closeStdin: boolean } {
  const withModel = (args: string[]) => (model ? [...args, "--model", model] : args);
  switch (agent) {
    case "claude-code":
      return {
        binary: "claude",
        args: withModel([
          "-p",
          "--input-format",
          "stream-json",
          "--output-format",
          "stream-json",
          "--verbose",
          "--permission-mode",
          "default",
          "--permission-prompt-tool",
          "stdio",
          "--no-session-persistence",
          "--settings",
          '{"sandbox":{"enabled":true}}',
        ]),
        stdin: [JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text: prompt }] } })],
        closeStdin: false,
      };
    case "codex":
      return {
        binary: "codex",
        args: [...withModel(["exec", "--json", "--sandbox", "workspace-write", "--ephemeral"]), "-"],
        stdin: [prompt],
        closeStdin: true,
      };
    case "opencode":
      throw new Error("The Rust bridge tests OpenCode ACP");
    case "agy":
      return {
        binary: "agy",
        args: [
          ...withModel([
            "--output-format",
            "stream-json",
            "--sandbox",
            ...(scheduled ? ["--disable-slash-commands"] : []),
          ]),
          "-p",
          prompt,
        ],
        stdin: [],
        closeStdin: true,
      };
  }
}

/** A temp git repository to use as an allowed Desktop folder. */
export function makeGitRepo(dir: string): string {
  spawnSync("git", ["init", "-q"], { cwd: dir });
  spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "init"], {
    cwd: dir,
  });
  return realpathSync(dir);
}
