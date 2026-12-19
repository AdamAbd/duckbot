import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Fake Instabox HTTP API for tests (never the real service, never a real machine). Implements
 * the endpoints `InstaboxClient` uses. `exec` really runs `bash -c` on this machine, inside a
 * temp HOME per machine, with the fake Coding Agent CLIs first on PATH, so Runs, worktrees, logs,
 * and Stop behave like on a Computer.
 *
 * Test controls: `state` (machines, exec count, last API key seen), `setState(id, state)`.
 */

export const FAKE_CLI_DIR = fileURLToPath(new URL("../fake-cli/", import.meta.url).href);

export interface FakeMachine {
  id: string;
  name: string;
  state: "running" | "suspended" | "creating";
  autoSuspendAfterSeconds: number;
  metadata: Record<string, string>;
  secrets: unknown;
  home: string;
}

export interface FakeInstaboxState {
  machines: Map<string, FakeMachine>;
  apiKeys: Set<string>;
  execs: number;
  /** Env var names passed to exec (never values). */
  execEnvNames: string[];
  creates: Array<{ templateId?: string; autoSuspendAfterSeconds?: number; secrets?: unknown }>;
}

export interface FakeInstabox {
  state: FakeInstaboxState;
  handle(request: Request): Promise<Response>;
  fetch: typeof fetch;
  setState(id: string, state: FakeMachine["state"]): void;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function runBash(
  cmd: string,
  options: {
    cwd: string;
    home: string;
    envs: Record<string, string>;
    stdin?: string;
    timeoutSeconds: number;
    extraEnv: Record<string, string>;
  },
): Promise<{ stdout: string; stderr: string; exitCode: number; timedOut: boolean }> {
  return new Promise((resolve) => {
    // Never a login shell: `/etc/profile` on Debian resets PATH and a real `claude` could run (D6).
    // The command also puts the fake CLIs first again, in case anything else changed PATH.
    const guarded = `export PATH=${JSON.stringify(FAKE_CLI_DIR)}:"$PATH"; hash -r; ${cmd}`;
    const child = spawn("bash", ["--noprofile", "--norc", "-c", guarded], {
      cwd: options.cwd,
      env: {
        PATH: `${FAKE_CLI_DIR}:${process.env.PATH ?? ""}`,
        HOME: options.home,
        LANG: "C.UTF-8",
        GIT_CONFIG_NOSYSTEM: "1",
        ...options.extraEnv,
        ...options.envs,
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString("utf8")));
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, options.timeoutSeconds * 1000);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ stdout, stderr, exitCode: timedOut ? 124 : (code ?? 1), timedOut });
    });
    child.stdin.on("error", () => {
      // Ignore EPIPE when a fast command exits before stdin flushes.
    });
    child.stdin.end(options.stdin ?? "");
  });
}

export function createFakeInstabox(options: { apiKey?: string; extraEnv?: Record<string, string> } = {}): FakeInstabox {
  const root = mkdtempSync(join(tmpdir(), "fake-instabox-"));
  const state: FakeInstaboxState = { machines: new Map(), apiKeys: new Set(), execs: 0, execEnvNames: [], creates: [] };
  let seq = 0;
  const op = (machineId: string, type: string) => ({
    id: `op_${(seq += 1)}`,
    machineId,
    type,
    state: "succeeded",
    error: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  const view = (m: FakeMachine) => ({
    id: m.id,
    name: m.name,
    state: m.state,
    desiredState: m.state,
    autoSuspendAfterSeconds: m.autoSuspendAfterSeconds,
    metadata: m.metadata,
    guestUser: "user",
  });

  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const key = request.headers.get("x-api-key") ?? request.headers.get("authorization")?.replace(/^Bearer /, "");
    if (!key || (options.apiKey && key !== options.apiKey)) return json({ error: { code: "unauthorized" } }, 401);
    state.apiKeys.add(key);
    const parts = url.pathname.split("/").filter(Boolean);
    const needsIdem = request.method !== "GET" && !(parts[3] === "exec");
    if (needsIdem && !request.headers.get("idempotency-key")) return json({ error: { code: "bad_request" } }, 400);

    if (parts[0] !== "v1") return json({ error: { code: "not_found" } }, 404);
    if (parts[1] === "operations" && parts[2]) return json({ ...op("", "noop"), id: parts[2] });
    if (parts[1] !== "machines") return json({ error: { code: "not_found" } }, 404);

    if (!parts[2] && request.method === "POST") {
      const body = (await request.json()) as {
        name: string;
        templateId?: string;
        autoSuspendAfterSeconds?: number;
        metadata?: Record<string, string>;
        secrets?: unknown;
      };
      state.creates.push({
        ...(body.templateId ? { templateId: body.templateId } : {}),
        ...(body.autoSuspendAfterSeconds !== undefined
          ? { autoSuspendAfterSeconds: body.autoSuspendAfterSeconds }
          : {}),
        secrets: body.secrets,
      });
      const id = `m_fake${(seq += 1)}`;
      const home = join(root, id);
      mkdirSync(home, { recursive: true });
      state.machines.set(id, {
        id,
        name: body.name,
        state: "running",
        autoSuspendAfterSeconds: body.autoSuspendAfterSeconds ?? 1800,
        metadata: body.metadata ?? {},
        secrets: body.secrets,
        home,
      });
      return json(op(id, "create"), 202);
    }
    const machine = [...state.machines.values()].find((m) => m.id === parts[2] || m.name === parts[2]);
    if (!machine) return json({ error: { code: "not_found" } }, 404);
    const action = parts[3];
    if (!action && request.method === "GET") return json(view(machine));
    if (!action && request.method === "PATCH") {
      const body = (await request.json()) as { autoSuspendAfterSeconds?: number };
      if (body.autoSuspendAfterSeconds !== undefined) machine.autoSuspendAfterSeconds = body.autoSuspendAfterSeconds;
      return json(view(machine));
    }
    if (action === "suspend") {
      machine.state = "suspended";
      return json(op(machine.id, "suspend"), 202);
    }
    if (action === "resume") {
      machine.state = "running";
      return json(op(machine.id, "resume"), 202);
    }
    if (action === "exec" && request.method === "POST") {
      if (machine.state !== "running") return json({ error: { code: "machine_suspended" } }, 409);
      const body = (await request.json()) as {
        cmd: string;
        cwd?: string;
        envs?: Record<string, string>;
        stdin?: string;
        timeoutSeconds?: number;
      };
      state.execs += 1;
      state.execEnvNames.push(...Object.keys(body.envs ?? {}));
      const result = await runBash(body.cmd, {
        cwd: body.cwd ?? machine.home,
        home: machine.home,
        envs: body.envs ?? {},
        ...(body.stdin !== undefined ? { stdin: body.stdin } : {}),
        timeoutSeconds: Math.min(body.timeoutSeconds ?? 60, 600),
        extraEnv: options.extraEnv ?? {},
      });
      return json({ ...result, truncated: false });
    }
    return json({ error: { code: "not_found" } }, 404);
  }

  return {
    state,
    handle,
    fetch: (input, init) => handle(new Request(input as RequestInfo, init)),
    setState(id, s) {
      const m = state.machines.get(id);
      if (m) m.state = s;
    },
  };
}
