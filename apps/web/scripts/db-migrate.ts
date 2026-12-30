// Apply D1 migrations (packages/db/migrations/d1) with the `cf` CLI.
// Local (default): the simulated database in .cloudflare/state, shared with `vp dev`.
// `--remote`: the production database; needs the installation D1 ID and a logged-in `cf`.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { D1_MIGRATIONS_DIR, LOCAL_D1_ID } from "../cloudflare.config.ts";
import { installation, localState } from "../installation.ts";

const { idKey, remoteId } = installation();
const remote = process.argv.includes("--remote");
if (remote && !remoteId) {
  console.error(`Set ${idKey} to the production D1 ID from cf d1 list.`);
  process.exit(1);
}
const databaseId = remote ? (remoteId as string) : LOCAL_D1_ID;
const result = spawnSync(
  process.execPath,
  [
    fileURLToPath(new URL("../bin/cf", import.meta.resolve("cf"))),
    "d1",
    "migrations",
    "apply",
    databaseId,
    "--dir",
    D1_MIGRATIONS_DIR,
    ...(remote ? ["--mode", "production"] : ["--local", "--persist-to", localState(process.env.DUCKBOT_E2E_STATE)]),
  ],
  { stdio: "inherit", cwd: fileURLToPath(new URL("..", import.meta.url)) },
);
if (result.error) throw result.error;
process.exit(result.status ?? 1);
