import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const webDir = fileURLToPath(new URL("..", import.meta.url));
const buildConfig = join(webDir, ".cloudflare/output/v1/workers/default/worker.config.json");

function run(command: string, args: string[], env: Record<string, string | undefined>): void {
  const done = spawnSync(command, args, { cwd: webDir, encoding: "utf8", env: { ...process.env, ...env } });
  if (done.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed\n${done.stdout}\n${done.stderr}`);
  }
}

/**
 * Prepare shared E2E artifacts once per test run:
 * 1. Build the `e2e` Worker and client bundle once for `vp preview` (no per-file Vite cold starts).
 * 2. Migrate a clean D1 database once so each suite clones it in milliseconds instead of invoking `cf`.
 */
export default function setup(): () => void {
  const skipBuild = process.env["DUCKBOT_E2E_SKIP_BUILD"] === "1" && existsSync(buildConfig);
  if (!skipBuild && process.env["DUCKBOT_E2E_FORCE_DEV"] !== "1") {
    run("bunx", ["vp", "build", "--mode", "e2e"], {
      NODE_ENV: "production",
      DUCKBOT_E2E_PREVIEW: "1",
    });
  }
  if (process.env["DUCKBOT_E2E_FORCE_DEV"] !== "1") {
    process.env["DUCKBOT_E2E_PREVIEW"] = "1";
  }

  const goldenState = mkdtempSync(join(tmpdir(), "duckbot-e2e-golden-"));
  run(process.execPath, ["scripts/db-migrate.ts"], {
    DUCKBOT_E2E_STATE: goldenState,
    DUCKBOT_INSTALLATION: undefined,
  });
  process.env["DUCKBOT_E2E_GOLDEN_STATE"] = goldenState;

  return () => {
    rmSync(goldenState, { recursive: true, force: true, maxRetries: 3 });
  };
}
