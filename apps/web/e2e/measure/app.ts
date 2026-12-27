import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { processGroup } from "../servers";

export const webDir = fileURLToPath(new URL("../..", import.meta.url));
const WEB_PORT = 3790;
const PROXY_PORT = 3791;
const EMULATE_PORT = 4791;
/** Nothing listens here, so no request can reach a real service. */
const NO_SERVICE = "http://localhost:9";

/** The page and the application API use this address. The proxy can cut the connection. */
export const PAGE_URL = `http://localhost:${PROXY_PORT}`;
/** The sample data uses this address. The proxy does not change it. */
export const SERVER_URL = `http://localhost:${WEB_PORT}`;

const ENV = {
  MODEL_BASE_URL: `http://localhost:${EMULATE_PORT}/v1`,
  TRUSTED_ORIGINS: `${PAGE_URL},${SERVER_URL}`,
  PUBLIC_URL: PAGE_URL,
  ECHO_MODEL: "on",
  ALLOW_INSECURE_LOCALHOST: "on",
  COMPOSIO_API_URL: NO_SERVICE,
  GITHUB_API_URL: NO_SERVICE,
  GITHUB_RAW_URL: NO_SERVICE,
  INSTABOX_API_URL: NO_SERVICE,
};

function run(command: string, args: string[], env: Record<string, string>): void {
  const done = spawnSync(command, args, { cwd: webDir, encoding: "utf8", env: { ...process.env, ...env } });
  if (done.status !== 0) throw new Error(`${command} ${args.join(" ")} failed\n${done.stdout}\n${done.stderr}`);
}

/** Production build of the interface and the Worker. Mode `e2e` keeps the Echo Model on. */
export function build(): void {
  run("bunx", ["vp", "build", "--mode", "e2e"], ENV);
}

export interface MeasuredApp {
  /** Close every connection to the server and refuse new ones. */
  cut(): void;
  restore(): void;
  stop(): void;
}

async function answers(url: string, logs: () => string): Promise<void> {
  const until = Date.now() + 90_000;
  while (Date.now() < until) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${url}\n${logs()}`);
}

/** The built application with an empty database, `emulate`, and a proxy in front of the server. */
export async function startApp(): Promise<MeasuredApp> {
  const state = mkdtempSync(join(tmpdir(), "duckbot-measure-"));
  const env = { ...ENV, DUCKBOT_E2E_STATE: state };
  run(process.execPath, ["scripts/db-migrate.ts"], env);
  const group = processGroup(webDir);
  group.run("bunx", ["emulate", "start", "--service", "ai", "--port", String(EMULATE_PORT)]);
  group.run("bunx", ["vp", "preview", "--mode", "e2e", "--strictPort", "--port", String(WEB_PORT)], env);

  const open = new Set<Socket>();
  let connected = true;
  const proxy = createServer((client) => {
    if (!connected) {
      client.destroy();
      return;
    }
    const server = connect(WEB_PORT, "localhost");
    for (const [socket, other] of [
      [client, server],
      [server, client],
    ] as const) {
      socket.setNoDelay(true);
      open.add(socket);
      socket.on("error", () => other.destroy());
      socket.on("close", () => {
        open.delete(socket);
        other.destroy();
      });
      socket.pipe(other);
    }
  });
  const stop = () => {
    for (const socket of open) socket.destroy();
    proxy.close();
    group.stop();
    rmSync(state, { recursive: true, force: true, maxRetries: 3 });
  };
  try {
    await new Promise<void>((resolve, reject) => proxy.once("error", reject).listen(PROXY_PORT, resolve));
    await answers(`http://localhost:${EMULATE_PORT}/_ai/rules`, group.logs);
    await answers(`${PAGE_URL}/api/health`, group.logs);
  } catch (error) {
    stop();
    throw error;
  }
  return {
    cut() {
      connected = false;
      for (const socket of open) socket.destroy();
    },
    restore: () => void (connected = true),
    stop,
  };
}
