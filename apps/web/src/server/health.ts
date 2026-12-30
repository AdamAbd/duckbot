import type { RouteResponse } from "@duckbot/data";
import { emailConfig, resolveVapidKeys } from "@duckbot/harness";
import journal from "../../../../packages/db/migrations/d1/meta/_journal.json";
import { env } from "./env";

type Health = RouteResponse<"health">;

async function migrationState(): Promise<Health["migrations"]> {
  const { results } = await env.DB.prepare("SELECT name FROM d1_migrations").all<{ name: string }>();
  const applied = new Set(results.map((row) => row.name));
  return journal.entries.every(({ tag }) => applied.has(`${tag}.sql`)) ? "current" : "missing";
}

async function checkMigrations(): Promise<Health["migrations"]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), 1000);
  });
  try {
    return await Promise.race([migrationState(), timeout]);
  } catch (error) {
    return error instanceof Error && error.message.includes("no such table: d1_migrations") ? "missing" : "unavailable";
  } finally {
    clearTimeout(timer);
  }
}

/** Keep the liveness answer independent of D1. Never return an exception or a binding value. */
export async function health(): Promise<Health> {
  const config = emailConfig(env);
  const core = [env.DB, env.KV, env.R2, env.BotAgent, env.UserHub, env.DesktopRelay, env.GroupDO, env.ChannelDO];
  const productionReady =
    env.ENVIRONMENT !== "production" ||
    (env.VECTORIZE && env.BETTER_AUTH_SECRET && (env.VAULT_MASTER_KEY || env.VAULT_MASTER_KEY_STORE));
  return {
    ok: true,
    server: "Duck Bot",
    version: env.RELEASE_VERSION,
    minAppVersion: "0.1.0",
    migrations: await checkMigrations(),
    bindings: core.every(Boolean) && productionReady ? "ready" : "missing",
    push: resolveVapidKeys(env) ? "on" : "off",
    email: config.domain && (config.provider !== "cloudflare" || env.EMAIL) ? "on" : "off",
  };
}
