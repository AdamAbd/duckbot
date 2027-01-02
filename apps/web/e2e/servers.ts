import { randomInt } from "node:crypto";
import { closeSync, cpSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import { createServer as createNetServer } from "node:net";
import { createFakeServices, type FakeServices } from "@duckbot/harness/testing";
import { fileURLToPath } from "node:url";

const webDir = fileURLToPath(new URL("..", import.meta.url));

export interface Servers {
  webUrl: string;
  emulateUrl: string;
  /** Local fakes of Composio, Infisical, GitHub, MCP servers, and an OAuth provider. */
  fakeUrl: string;
  fake: FakeServices;
  logs: () => string;
  /** Folder with the plain data of D1 and the Durable Objects. */
  stateDir: string;
  stop: () => void;
}

/** Changes rows in D1 of the dev server, for a state that needs time, such as an old sign-in. */
export function changeD1(stateDir: string, statement: string, ...values: string[]): void {
  let changed = 0;
  for (const file of readdirSync(stateDir, { recursive: true, withFileTypes: true })) {
    if (!file.isFile() || !file.name.endsWith(".sqlite")) continue;
    const d1 = new DatabaseSync(join(file.parentPath, file.name));
    d1.exec("PRAGMA busy_timeout = 5000");
    // The Durable Objects have files too.
    if (d1.prepare("SELECT 1 FROM sqlite_master WHERE name = 'session'").get())
      changed += Number(d1.prepare(statement).run(...values).changes);
    d1.close();
  }
  if (changed === 0) throw new Error("No row in D1 changed");
}

async function waitFor(url: string, timeoutMs: number, intervalMs = 500, exited?: () => string | null): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const dead = exited?.();
    if (dead) throw new Error(`Server exited while waiting for ${url}: ${dead}`);
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

/**
 * Wait until the dev server answers twice in a row, the second time on an API route. The Vite
 * dependency optimizer can reload the Worker right after the first `/api/health` (D12); the
 * first real API call of a suite then lost its socket.
 * Prebuilt `vp preview` has no optimizer reload, so one successful pass suffices.
 */
async function waitForStable(
  webUrl: string,
  timeoutMs: number,
  passes = 2,
  exited?: () => string | null,
): Promise<void> {
  const until = Date.now() + timeoutMs;
  const intervalMs = passes === 1 ? 100 : 1_000;
  let ok = 0;
  while (Date.now() < until) {
    const dead = exited?.();
    if (dead) throw new Error(`Server exited while waiting for stable ${webUrl}: ${dead}`);
    try {
      // Browser commands block the event loop. Close probe sockets before the first test.
      const probe = { headers: { connection: "close" } };
      const health = await fetch(`${webUrl}/api/health`, probe);
      // An unauthenticated API route loads the route modules (and their dependencies) once.
      const me = await fetch(`${webUrl}/api/me`, probe);
      ok = health.ok && me.status < 500 ? ok + 1 : 0;
      if (ok >= passes) return;
    } catch {
      ok = 0;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out waiting for a stable ${webUrl}`);
}

/**
 * Choose a free port below the range that Linux and macOS give to outgoing connections. A port from that
 * range can go to a browser or a different suite before the server of this suite starts.
 */
export async function allocatePort(): Promise<number> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const port = randomInt(20_000, 32_000);
    if (await isPortFree(port)) return port;
  }
  throw new Error("No free port for the test servers");
}

const isPortFree = (port: number) =>
  new Promise<boolean>((resolve) => {
    const probe = createNetServer()
      .once("error", () => resolve(false))
      .once("listening", () => probe.close(() => resolve(true)))
      .listen(port);
  });

/** Serve a fetch-style handler over HTTP (the Worker reaches it like a real service). */
export async function serveHandler(handle: (request: Request) => Promise<Response>, port: number): Promise<Server> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
      const request = new Request(`http://localhost:${port}${req.url ?? "/"}`, {
        method: req.method,
        headers,
        body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
      });
      handle(request)
        .then(async (response) => {
          res.writeHead(response.status, Object.fromEntries(response.headers));
          res.end(Buffer.from(await response.arrayBuffer()));
        })
        .catch((error: unknown) => {
          res.writeHead(500);
          res.end(String(error));
        });
    });
  });
  await new Promise<void>((resolve) => server.listen(port, resolve));
  return server;
}

/** Resolve once nothing listens on `port` (a previous suite's server is gone). */
async function portFree(port: number, timeoutMs = 20_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await isPortFree(port)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Port ${port} is still in use`);
}

/**
 * Process groups not stopped yet (D15). `stopAllProcessGroups()` runs after every E2E file
 * (`e2e/setup.ts`), so a `beforeAll` that timed out before `startServers` returned leaks nothing.
 * Exit and termination signals of the test process kill what is left.
 */
const liveGroups = new Set<number>();
let exitHook = false;
function killGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {
    // already gone
  }
}
const testStates = new Set<string>();
/** The last output of each server that this E2E file started, for the error of a failed request. */
const serverLogs = new Set<() => string>();
export const lastServerLogs = () => [...serverLogs].map((logs) => logs().slice(-2_000)).join("\n---\n");
export function stopAllProcessGroups(): void {
  for (const pid of liveGroups) {
    killGroup(pid, "SIGTERM");
    setTimeout(() => killGroup(pid, "SIGKILL"), 3_000).unref();
  }
  liveGroups.clear();
  serverLogs.clear();
  for (const state of testStates) rmSync(state, { recursive: true, force: true, maxRetries: 3 });
  testStates.clear();
}
function trackGroup(pid: number): void {
  liveGroups.add(pid);
  if (exitHook) return;
  exitHook = true;
  const killAll = () => {
    for (const p of liveGroups) killGroup(p, "SIGKILL");
  };
  process.once("exit", killAll);
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(signal, () => {
      killAll();
      // Then the default action of the signal (the process ends).
      process.kill(process.pid, signal);
    });
  }
}

/**
 * Child processes in their own process group, so `stop()` also ends what `bunx` started (the Vite
 * dev server, workerd, and `emulate`). Otherwise they outlive the suite and hold the port.
 */
export function processGroup(cwd: string) {
  const logDir = mkdtempSync(join(tmpdir(), "duckbot-e2e-log-"));
  const logFile = join(logDir, "server.log");
  testStates.add(logDir);
  let extraOutput = "";
  let exitedMessage: string | null = null;
  const children: ChildProcess[] = [];
  const logs = () => {
    try {
      return readFileSync(logFile, "utf8") + extraOutput;
    } catch {
      return extraOutput;
    }
  };
  serverLogs.add(logs);
  return {
    run(cmd: string, args: string[], env: Record<string, string> = {}) {
      // Redirect stdio to a file instead of a 64 KB OS pipe: synchronous `execFileSync` browser
      // loops block Node's event loop and otherwise deadlock child servers when the pipe fills.
      const fd = openSync(logFile, "a");
      let child: ChildProcess;
      try {
        child = spawn(cmd, args, {
          cwd,
          env: { ...process.env, ...env },
          stdio: ["ignore", fd, fd],
          detached: true,
        });
      } finally {
        closeSync(fd);
      }
      child.on("exit", (code, signal) => {
        const msg = `${cmd} ${args.join(" ")}: exit ${signal ?? code}`;
        if (!exitedMessage) exitedMessage = msg;
        extraOutput += `\n[${msg}]\n`;
      });
      if (child.pid !== undefined) trackGroup(child.pid);
      children.push(child);
    },
    exited: () => exitedMessage,
    logs,
    stop() {
      for (const child of children.splice(0)) {
        const pid = child.pid;
        if (pid === undefined) continue;
        killGroup(pid, "SIGTERM");
        setTimeout(() => {
          killGroup(pid, "SIGKILL");
          liveGroups.delete(pid);
        }, 3_000).unref();
      }
    },
  };
}

/**
 * `vp dev` args and env for an E2E web server. `--bypass-lock` lets suites run next to other dev
 * servers of this project; its own Vite cache (per port) keeps one server's dependency optimizer
 * from deleting files another server is loading.
 */
export function e2eDevCommand(webPort: number): { args: string[]; env: Record<string, string> } {
  return {
    args: ["vp", "dev", "--mode", "e2e", "--bypass-lock", "--port", String(webPort)],
    env: { DUCKBOT_VITE_CACHE_DIR: `node_modules/.vite-e2e-${webPort}` },
  };
}

export interface StartServersOptions {
  webPort?: number;
  emulatePort?: number;
  fakePort?: number;
  /** Start the local `@emulators/ai` server. Off by default because most suites use Echo or local fakes. */
  emulate?: boolean;
  /** More env for the web server (for example `INSTABOX_API_URL`). */
  env?: Record<string, string>;
  /** More local fakes to serve, each on its own port. */
  extraServers?: Array<{ port: number; handle: (request: Request) => Promise<Response> }>;
}

/** Nothing listens here, so a non-emulate test that unexpectedly calls a Model fails fast. */
const NO_MODEL_SERVICE = "http://127.0.0.1:9/v1";

/**
 * Start the fake services, optional `emulate` (AI), and the web server in `e2e` mode pointed at
 * them. The Echo Model (`duckbot-echo`) is on; http://localhost services are allowed.
 * Uses the prebuilt `vp preview` bundle and golden D1 template when `globalSetup` prepared them.
 */
export async function startServers({
  webPort: requestedWebPort = 3100,
  emulatePort: requestedEmulatePort = 4114,
  fakePort: requestedFakePort = 4199,
  emulate = false,
  env = {},
  extraServers = [],
}: StartServersOptions = {}): Promise<Servers> {
  const dynamicPorts = process.env["DUCKBOT_E2E_DYNAMIC_PORTS"] !== "0";
  const webPort = dynamicPorts ? await allocatePort() : requestedWebPort;
  const fakePort = dynamicPorts ? await allocatePort() : requestedFakePort;
  const emulatePort = emulate ? (dynamicPorts ? await allocatePort() : requestedEmulatePort) : requestedEmulatePort;

  const state = env.DUCKBOT_E2E_STATE ?? mkdtempSync(join(tmpdir(), "duckbot-e2e-"));
  if (!env.DUCKBOT_E2E_STATE) testStates.add(state);

  const goldenState = process.env["DUCKBOT_E2E_GOLDEN_STATE"];
  if (!env.DUCKBOT_E2E_STATE && !env.DUCKBOT_INSTALLATION && goldenState) {
    cpSync(goldenState, state, { recursive: true });
  } else if (!env.DUCKBOT_E2E_STATE || env.DUCKBOT_INSTALLATION) {
    const migrate = spawnSync(process.execPath, ["scripts/db-migrate.ts"], {
      cwd: webDir,
      encoding: "utf8",
      env: {
        ...process.env,
        DUCKBOT_INSTALLATION: env.DUCKBOT_INSTALLATION ?? process.env.DUCKBOT_INSTALLATION,
        DUCKBOT_E2E_STATE: state,
      },
    });
    if (migrate.status !== 0) throw new Error(`D1 migrate failed: ${migrate.stderr}`);
  }

  const portsToCheck = [webPort, fakePort, ...(emulate ? [emulatePort] : []), ...extraServers.map((x) => x.port)];
  await Promise.all(portsToCheck.map((p) => portFree(p)));
  const fake = createFakeServices({ mcpToken: "mcp-e2e-token-0001" });
  const fakeServer = await serveHandler((r) => fake.handle(r), fakePort);
  const extras = await Promise.all(extraServers.map((x) => serveHandler(x.handle, x.port)));
  const closeFakes = () => {
    fakeServer.close();
    for (const x of extras) x.close();
  };
  const fakeUrl = `http://localhost:${fakePort}`;
  const emulateUrl = emulate ? `http://localhost:${emulatePort}` : "http://127.0.0.1:9";
  const webUrl = `http://localhost:${webPort}`;
  const usePreview = process.env["DUCKBOT_E2E_PREVIEW"] === "1" && !env.DUCKBOT_INSTALLATION;
  const serverCmd = usePreview
    ? {
        args: ["vp", "preview", "--mode", "e2e", "--bypass-lock", "--strictPort", "--port", String(webPort)],
        env: { DUCKBOT_E2E_PREVIEW: "1" } as Record<string, string>,
      }
    : e2eDevCommand(webPort);
  // The caller does not know the dynamic web port, so its own origins are added to this one.
  const trustedOrigins = [webUrl, "tauri://localhost", "duckbot://", env.TRUSTED_ORIGINS].filter(Boolean).join(",");
  const previewDefaults: Record<string, string> = usePreview
    ? {
        AI_GATEWAY_URL: "",
        AI_GATEWAY_TOKEN: "",
        MODEL_CATALOG_URL: "",
        SYNTHETIC_SCREEN: "",
        INSTABOX_API_URL: "",
        TELEGRAM_API_URL: "",
        ACCOUNT_EMAIL_FROM: "",
        ACCOUNT_EMAIL_FAKE_URL: "",
        ADMIN_OWNER_ID: "",
        ACCOUNT_DELETION: "on",
        E2E_SHORT_REMOVAL: "",
      }
    : {};

  let group = processGroup(webDir);
  for (let attempt = 1; ; attempt++) {
    group = processGroup(webDir);
    if (emulate) {
      group.run("bunx", ["emulate", "start", "--service", "ai", "--port", String(emulatePort)]);
    }
    group.run("bunx", serverCmd.args, {
      ...previewDefaults,
      ...serverCmd.env,
      DUCKBOT_E2E_STATE: state,
      MODEL_BASE_URL: emulate ? `${emulateUrl}/v1` : NO_MODEL_SERVICE,
      ECHO_MODEL: "on",
      ALLOW_INSECURE_LOCALHOST: "on",
      COMPOSIO_API_URL: fakeUrl,
      APP_MCP_BASE_URL: fakeUrl,
      GITHUB_API_URL: fakeUrl,
      GITHUB_RAW_URL: `${fakeUrl}/raw`,
      DESKTOP_FAKE_OAUTH_URL: fakeUrl,
      PUBLIC_URL: webUrl,
      ...env,
      TRUSTED_ORIGINS: trustedOrigins,
    });
    try {
      const pollMs = usePreview ? 100 : 500;
      if (emulate) await waitFor(`${emulateUrl}/_ai/rules`, 60_000, pollMs, group.exited);
      await waitFor(`${webUrl}/api/health`, 120_000, pollMs, group.exited);
      await waitForStable(webUrl, 30_000, usePreview ? 1 : 2, group.exited);
      break;
    } catch (error) {
      const logs = group.logs();
      group.stop();
      if (attempt >= 2) {
        closeFakes();
        throw new Error(`${(error as Error).message}\n${logs}`);
      }
      await Promise.all([portFree(webPort), ...(emulate ? [portFree(emulatePort)] : [])]);
    }
  }
  const running = group;
  return {
    webUrl,
    emulateUrl,
    fakeUrl,
    fake,
    logs: running.logs,
    stateDir: state,
    stop: () => {
      running.stop();
      closeFakes();
    },
  };
}
