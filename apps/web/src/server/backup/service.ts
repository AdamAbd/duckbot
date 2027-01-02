import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { botAgentName, channelObjectName, groupObjectName, userHubName } from "@duckbot/domain";
import type { BackupObject } from "@duckbot/harness";
import type { WebEnv } from "../env";
import { sha256Hex } from "../hash";
import { checked, createArchive, type Part } from "./archive";

export const tables =
  "user account bots computers desktops groups channels group_members channel_members open_approvals bot_shares email_settings email_threads email_messages telegram_connections reports skills admin_activity admin_runs admin_health admin_skill_events admin_bot_counts admin_features admin_apps catalog_settings skill_stops ready_bots skill_catalog pending_hub_removal".split(
    " ",
  );
export const omitted =
  "session verification jwks oauth_access_token oauth_refresh_token oauth_client oauth_client_assertion oauth_client_resource oauth_consent oauth_resource pairing_codes desktop_pairings".split(
    " ",
  );
type Server = WebEnv & { BACKUPS: R2Bucket; INSTALLATION_ID: string };
function enabled(env: WebEnv): env is Server {
  return !!(
    env.OWNER_SETUP &&
    env.BACKUPS &&
    env.BACKUPS !== env.R2 &&
    env.INSTALLATION_ID &&
    /^duckbot-[a-f0-9]{12}$/.test(env.INSTALLATION_ID)
  );
}
async function owner(env: Server) {
  return env.DB.prepare(
    "SELECT id,timezone FROM user WHERE deletion_started_at IS NULL AND (SELECT COUNT(*) FROM user)=1 AND EXISTS (SELECT 1 FROM owner_setup WHERE id=1 AND used_at>0)",
  ).first<{ id: string; timezone: string }>();
}

function localTime(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const value = (type: string) => parts.find((p) => p.type === type)!.value;
  return { day: [value("year"), value("month"), value("day")].join("-"), hour: Number(value("hour")) };
}
const lock = (env: Server) => "v1/" + env.INSTALLATION_ID + "/lease";
async function lease(env: Server) {
  const object = await env.BACKUPS.head(lock(env));
  return { object, until: Number(object?.customMetadata?.until), pause: Number(object?.customMetadata?.pause) };
}
export async function waitForCopy(env: WebEnv) {
  if (!enabled(env)) return;
  while ((await lease(env)).pause > Date.now()) await new Promise((resolve) => setTimeout(resolve, 500));
}

async function objects(env: Server, user: string) {
  const list = new Map<string, BackupObject>();
  function add(kind: "UserHub" | "DesktopRelay" | "BotAgent" | "ChannelDO" | "GroupDO", name: string) {
    list.set(kind + "/" + name, env[kind].getByName(name) as unknown as BackupObject);
  }
  add("UserHub", userHubName(user));
  add("DesktopRelay", user);
  for (const [table, kind, make] of [
    ["bots", "BotAgent", botAgentName],
    ["groups", "GroupDO", groupObjectName],
    ["channels", "ChannelDO", channelObjectName],
  ] as const) {
    const { results } = await env.DB.prepare("SELECT id FROM " + table + " WHERE user_id=? ORDER BY id")
      .bind(user)
      .all<{ id: string }>();
    for (const { id } of results) add(kind, make(user, id));
  }
  return list;
}

async function* database(db: D1Database): AsyncGenerator<Part> {
  for (const name of [...tables, "d1_migrations"]) {
    const where = name === "account" ? " WHERE provider_id='credential'" : "";
    const columns = name === "account" ? "id,account_id,provider_id,user_id,password,created_at,updated_at" : "*";
    let after: number | undefined;
    for (;;) {
      const filter = after === undefined ? where : where + (where ? " AND" : " WHERE") + " rowid>?";
      const query = db.prepare(
        "SELECT rowid AS __position," + columns + ' FROM "' + name + '"' + filter + " ORDER BY rowid LIMIT 16",
      );
      const { results }: D1Result<Record<string, unknown>> = await (
        after === undefined ? query : query.bind(after)
      ).all();
      if (results.length) after = Number(results.at(-1)!.__position);
      yield { store: "D1", name, rows: results.map(({ __position, ...row }) => row) };
      if (results.length < 16) break;
    }
  }
}

async function* inventory(bucket: R2Bucket) {
  let startAfter: string | undefined;
  for (;;) {
    const page = await bucket.list({ startAfter, limit: 256 });
    for (const item of page.objects) {
      startAfter = item.key;
      if (item.key.startsWith("exports/")) continue;
      yield item;
    }
    if (!page.truncated) return;
  }
}

async function* records(db: D1Database, all: Map<string, BackupObject>, id: string): AsyncGenerator<Part> {
  yield* database(db);
  for (const [store, stub] of all) {
    let cursor: string | undefined;
    do {
      const page = await stub.readBackup(id, cursor);
      for (const table of page.tables) yield { store, ...table };
      cursor = page.next;
    } while (cursor);
  }
}

async function* snapshot(
  env: Server,
  user: string,
  id: string,
  setPause: (until: number) => Promise<void>,
): AsyncGenerator<Part> {
  const files = ["", ""];
  // Content-addressed and unique file keys can be copied before pausing.
  // Skills and daily archives can change at the same key.
  const phase = (key: string) => (/^(attachments|pictures|reports)\//.test(key) ? 0 : 1);
  async function* copyFiles(pass: 0 | 1): AsyncGenerator<Part> {
    const chunk = 6 * 1024 * 1024;
    for await (const { key, etag, version, size } of inventory(env.R2)) {
      if (phase(key) !== pass) continue;
      files[pass] = await sha256Hex(files[pass] + JSON.stringify([key, etag, version]));
      for (let offset = 0; ; offset += chunk) {
        const body = await env.R2.get(key, {
          ...(size === 0 ? {} : { range: { offset, length: chunk } }),
          onlyIf: { etagMatches: etag },
        });
        if (!body || !("body" in body) || body.version !== version) throw new Error("File changed");
        const bytes = Buffer.from(await body.arrayBuffer());
        if (bytes.length !== Math.min(chunk, body.size - offset)) throw new Error("Incomplete file");
        yield {
          store: "R2",
          name: key,
          offset,
          size: body.size,
          data: bytes,
          metadata: body.httpMetadata,
          custom: body.customMetadata,
        };
        if (offset + chunk >= body.size) break;
      }
    }
  }
  yield* copyFiles(0);
  const until = Date.now() + 90000;
  await setPause(until);
  const all = await objects(env, user);
  try {
    for (const stub of all.values()) await stub.pauseBackup({ id, until });
    yield* copyFiles(1);
    // Work that started before the lease can finish at an await. Compare both
    // passes while all leases are held. Never publish mixed generations.
    const first = createHash("sha256"),
      second = createHash("sha256");
    for await (const part of records(env.DB, all, id)) {
      first.update(JSON.stringify(part));
      yield part;
    }
    const current = ["", ""];
    for await (const { key, etag, version } of inventory(env.R2)) {
      const pass = phase(key);
      current[pass] = await sha256Hex(current[pass] + JSON.stringify([key, etag, version]));
    }
    if (current[0] !== files[0] || current[1] !== files[1]) throw new Error("Files changed");
    for await (const part of records(env.DB, all, id)) second.update(JSON.stringify(part));
    if (
      first.digest("hex") !== second.digest("hex") ||
      JSON.stringify([...(await objects(env, user)).keys()]) !== JSON.stringify([...all.keys()])
    )
      throw new Error("Records changed");
    if (Date.now() >= until) throw new Error("Backup expired");
  } finally {
    await Promise.allSettled([...all.values()].map((stub) => stub.resumeBackup(id)));
    await setPause(0);
  }
}
export async function runBackup(env: WebEnv, user: string, day: string) {
  if (!enabled(env) || (await owner(env))?.id !== user) throw new Error("Owner required");
  const migration = await env.DB.prepare("SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1").first<{
    name: string;
  }>();
  if (!migration) throw new Error("Missing migration");
  const { object, until } = await lease(env);
  if (until > Date.now()) throw new Error("Backup in progress");
  const expires = Date.now() + 14 * 60000;
  const id = crypto.randomUUID();
  let previous = object?.etag;
  async function update(server: Server, pause: number, end = expires) {
    const saved = await server.BACKUPS.put(lock(server), JSON.stringify({ id, pause, end }), {
      onlyIf: previous ? { etagMatches: previous } : { etagDoesNotMatch: "*" },
      customMetadata: { until: String(end), pause: String(pause) },
    });
    if (!saved) throw new Error("Backup in progress");
    previous = saved.etag;
  }
  await update(env, 0);
  try {
    return await createArchive(
      env.BACKUPS,
      { installationId: env.INSTALLATION_ID, release: env.RELEASE_VERSION, migration: migration.name, day },
      snapshot(env, user, id, (pause) => update(env, pause)),
      async () => {
        if (Date.now() >= expires || (await lease(env)).object?.etag !== previous) throw new Error("Backup expired");
      },
    );
  } finally {
    await update(env, 0, 0);
  }
}

export async function nightly(env: WebEnv, date: Date) {
  if (!enabled(env)) return;
  const user = await owner(env);
  if (!user) return;
  const { day, hour } = localTime(date, user.timezone);
  if (hour < 2 || hour >= 5) return;
  if ((await checked(env.BACKUPS, env.INSTALLATION_ID)).some((m) => m.day === day)) return;
  return runBackup(env, user.id, day);
}

export async function backupRequest(env: WebEnv, request: Request, session: () => Promise<string | null>) {
  const url = new URL(request.url);
  const reply = (status: number, data: unknown = { ok: false }) =>
    Response.json(data, { status, headers: { "cache-control": "no-store" } });
  if (!enabled(env)) return reply(404);
  const user = await owner(env);
  if (!user || user.id !== (await session())) return reply(403);
  const summary = ({
    id,
    created,
    release,
    migration,
  }: {
    id: string;
    created: number;
    release: string;
    migration: string;
  }) => ({ id, created, release, migration });
  if (request.method === "GET") {
    const copies = await checked(env.BACKUPS, env.INSTALLATION_ID);
    if (url.pathname === "/api/backups") return reply(200, copies.map(summary));
    const copy = copies.find((c) => url.pathname === "/api/backups/" + c.id);
    return copy ? reply(200, summary(copy)) : reply(404);
  }
  if (request.method !== "POST" || url.pathname !== "/api/backups") return reply(404);
  if (
    request.headers.get("origin") !== url.origin ||
    request.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return reply(403);
  try {
    return reply(201, summary(await runBackup(env, user.id, localTime(new Date(), user.timezone).day)));
  } catch {
    return reply(503, { ok: false, message: "The backup is not ready. Try again later." });
  }
}
