import { migrateDurableObject } from "@duckbot/db";
import * as bot from "@duckbot/db/bot-agent";
import * as hub from "@duckbot/db/user-hub";
import * as group from "@duckbot/db/group";
import * as channel from "@duckbot/db/channel";
import { fakeDoStorage, tableNames } from "../../../../../packages/harness/src/testing/do-sqlite";
import { RelayCore } from "../../../../../packages/harness/src/relay/relay-core";
import { pause, resume, backupPage, type Lease } from "../../../../../packages/harness/src/account/backup";
import {
  DEV_VAULT_MASTER_KEY,
  importMasterKey,
  sealSecret,
  openSecret,
  secretAad,
  type SealedSecret,
} from "../../../../../packages/harness/src/permissions/vault-crypto";
import { expect, it, vi } from "vite-plus/test";
import { FakeR2 } from "../../../../../packages/harness/src/testing/fake-r2";
import { testD1 } from "../test-d1";
import type { WebEnv } from "../env";
import { backupRequest, nightly, runBackup } from "./service";
import { checked, verify } from "./archive";

function fixture() {
  const { d1, binding } = testD1();
  d1.exec(`CREATE TABLE owner_setup(id INTEGER,used_at INTEGER,code_hash TEXT);
 INSERT INTO owner_setup VALUES(1,42,'private');
 CREATE TABLE d1_migrations(id INTEGER,name TEXT);
 INSERT INTO d1_migrations VALUES(1,'0029.sql');
 INSERT INTO user(id,name,email,timezone) VALUES('u','Owner','owner@example.com','Europe/Paris');
 INSERT INTO session(id,token,user_id,expires_at,updated_at) VALUES('s','private','u',99,1);
 INSERT INTO bots(id,user_id,slug,name,role) VALUES('b','u','bot','Bot','specialist');
 INSERT INTO groups(id,user_id,name) VALUES('g','u','Group');
 INSERT INTO channels(id,user_id,name,slug) VALUES('c','u','Channel','channel');`);
  const bucket = new FakeR2();
  const files = new FakeR2();
  const paused = new Set<string>();
  const objects = Object.fromEntries(
    ["BotAgent", "UserHub", "GroupDO", "ChannelDO", "DesktopRelay"].map((kind) => [
      kind,
      {
        getByName: () => ({
          pauseBackup: async () => {
            paused.add(kind);
          },
          resumeBackup: async () => {
            paused.delete(kind);
          },
          readBackup: async () => {
            expect(paused.size).toBe(5);
            return { tables: [{ name: "settings", rows: [{ id: kind }] }] };
          },
        }),
      },
    ]),
  );
  const env = {
    ...objects,
    DB: binding,
    OWNER_SETUP: "pending",
    BACKUPS: bucket,
    R2: files,
    RELEASE_VERSION: "1.0",
    INSTALLATION_ID: "duckbot-0123456789ab",
  } as unknown as WebEnv;
  return { env, d1, files, bucket, paused };
}
it.each(["GET /api/backups", "GET /api/backups/abc", "POST /api/backups"])(
  "checks the owner before %s",
  async (route) => {
    const { env } = fixture();
    const [method, path] = route.split(" ");
    const request = new Request("https://example.com" + path, {
      method,
      headers: { origin: "https://example.com", "content-type": "application/json" },
    });
    for (const id of [null, "another"]) expect((await backupRequest(env, request, async () => id)).status).toBe(403);
    expect((await backupRequest({ ...env, OWNER_SETUP: undefined }, request, async () => "u")).status).toBe(404);
  },
);
it("restores D1, files and five object streams without old sessions", async () => {
  const { env, files, paused } = fixture();
  await files.put("attachments/u/a", new Uint8Array(7_000_001).fill(12));
  const copy = await runBackup(env, "u", "2027-01-02");
  expect(paused.size).toBe(0);
  const target = testD1().d1;
  let bytes = 0;
  const objects = new Set();
  await verify(env.BACKUPS!, copy, (p) => {
    if (!("rows" in p)) {
      expect(p.data.every((byte) => byte === 12)).toBe(true);
      bytes += p.data.length;
      return;
    }
    expect(JSON.stringify(p)).not.toContain("private");
    if (p.store !== "D1") {
      objects.add(p.store);
      return;
    }
    if (p.name === "d1_migrations") return;
    for (const row of p.rows)
      target
        .prepare(
          'INSERT INTO "' +
            p.name +
            '" (' +
            Object.keys(row).join(",") +
            ") VALUES (" +
            Object.keys(row)
              .map(() => "?")
              .join(",") +
            ")",
        )
        .run(...(Object.values(row) as string[]));
  });
  expect(target.prepare("SELECT id FROM bots").get()?.id).toBe("b");
  expect(target.prepare("SELECT * FROM session").all()).toEqual([]);
  expect(objects.size).toBe(5);
  expect(bytes).toBe(7_000_001);
});
it("resumes every object on a failed copy", async () => {
  const { env, paused } = fixture();
  env.GroupDO = {
    getByName: () => ({
      pauseBackup: async () => {
        throw Error();
      },
      resumeBackup: async () => {},
    }),
  } as never;
  await expect(runBackup(env, "u", "2027-01-02")).rejects.toThrow();
  expect(paused.size).toBe(0);
});
it("uses one local day across the repeated hour", async () => {
  const { env } = fixture();
  for (const hour of ["00", "01"]) await nightly(env, new Date("2027-10-31T" + hour + ":17:00Z"));
  expect(await checked(env.BACKUPS!, env.INSTALLATION_ID!)).toHaveLength(1);
  const db = vi.spyOn(env.DB, "prepare");
  await nightly({ ...env, OWNER_SETUP: undefined }, new Date());
  expect(db).not.toHaveBeenCalled();
});

function migrated() {
  const stores = new Map<string, ReturnType<typeof fakeDoStorage>>();
  for (const [kind, schema] of Object.entries({
    BotAgent: bot,
    UserHub: hub,
    GroupDO: group,
    ChannelDO: channel,
    DesktopRelay: null,
  })) {
    const storage = fakeDoStorage();
    if (schema) migrateDurableObject(storage, schema.migrations);
    else new RelayCore({ sql: storage.sql } as never);
    storage.db.exec("CREATE TABLE cf_agents_jobs(id TEXT PRIMARY KEY,fn TEXT) WITHOUT ROWID");
    stores.set(kind, storage);
  }
  return stores;
}

it("loads every object into empty migrated stores with outbound work disabled", async () => {
  const { env } = fixture();
  const source = migrated(),
    target = migrated();
  for (const [kind, storage] of source) {
    const state = { ...storage, getAlarm: async () => 5000 } as unknown as DurableObjectStorage;
    Object.assign(env, {
      [kind]: {
        getByName: () => ({
          pauseBackup: async (l: Lease) => pause(state, l),
          readBackup: async (id: string, cursor?: string) => backupPage(state, id, cursor),
          resumeBackup: async (id: string) => resume(state, id),
        }),
      },
    });
    for (const table of tableNames(storage.db)) {
      if (
        table.startsWith("__") ||
        table === "chat_position" ||
        table === "messages" ||
        table === "messages_fts" ||
        table.startsWith("messages_fts_")
      )
        continue;
      const columns = storage.db.prepare('PRAGMA table_info("' + table + '")').all();
      const values = columns.map((c) => (c.type === "INTEGER" ? 1 : JSON.stringify(kind + "." + table + "." + c.name)));
      storage.db.prepare('INSERT INTO "' + table + '" VALUES (' + values.map(() => "?").join(",") + ")").run(...values);
    }
  }
  const history = source.get("BotAgent")!.db;
  history.exec(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<10001)
 INSERT INTO messages(id,thread_id,role,parts,seq,created_at) SELECT 'm'||i,'main','user','[]',i,i FROM n;
 UPDATE turns SET status='working'; UPDATE approvals SET status='pending';`);
  source.get("DesktopRelay")!.kv.put("folder:desk", "folder");
  const master = await importMasterKey(DEV_VAULT_MASTER_KEY);
  const aad = secretAad("u", "key", "example");
  const sealed = await sealSecret(master, "test secret", aad);
  source
    .get("UserHub")!
    .db.prepare("UPDATE secrets SET id='key',name='example',ciphertext=?,iv=?,wrapped_key=?,wrap_iv=?")
    .run(sealed.ciphertext, sealed.iv, sealed.wrappedKey, sealed.wrapIv);
  const copy = await runBackup(env, "u", "2027-01-02");
  expect(copy.uncertainActions).toBe("reconcile");
  const alarms: number[] = [];
  const positions = new Map<typeof history, number>();
  await verify(env.BACKUPS!, copy, (part) => {
    if (!("rows" in part) || part.store === "D1" || part.name.startsWith("__")) return;
    const store = target.get(part.store.split("/")[0]!)!;
    expect(JSON.stringify(part)).not.toContain("test secret");
    for (const row of part.rows) {
      if (part.name === "chat_position") {
        positions.set(store.db, Number(row.position));
        continue;
      }
      if (part.name === "@alarm") {
        alarms.push(Number(row.alarm));
        continue;
      }
      if (part.name === "@kv") {
        store.kv.put(String(row.key), row.value);
        continue;
      }
      store.db
        .prepare(
          'INSERT INTO "' +
            part.name +
            '" VALUES (' +
            Object.keys(row)
              .map(() => "?")
              .join(",") +
            ")",
        )
        .run(...(Object.values(row) as string[]));
    }
  });
  // Message triggers increment this cursor. Restore its original value last.
  for (const [db, position] of positions)
    db.prepare("INSERT OR REPLACE INTO chat_position(rowid,position) VALUES(1,?)").run(position);
  expect(alarms).toEqual([5000, 5000, 5000, 5000, 5000]);
  expect(target.get("DesktopRelay")!.kv.get("folder:desk")).toBe("folder");
  for (const [kind, storage] of target) {
    for (const table of tableNames(storage.db)) {
      if (table.startsWith("__") || table === "messages_fts" || table.startsWith("messages_fts_")) continue;
      const read = 'SELECT * FROM "' + table + '"';
      const excluded = [
        "push_subscriptions",
        "mcp_sign_ins",
        "pairing_tries",
        "data_downloads",
        "data_download_entries",
        "data_download_parts",
      ];
      expect(storage.db.prepare(read).all(), kind + "." + table).toEqual(
        excluded.includes(table) ? [] : source.get(kind)!.db.prepare(read).all(),
      );
    }
  }
  const restored = target
    .get("UserHub")!
    .db.prepare("SELECT ciphertext,iv,wrapped_key AS wrappedKey,wrap_iv AS wrapIv FROM secrets")
    .get();
  expect(await openSecret(master, restored as unknown as SealedSecret, aad)).toBe("test secret");
});

it("serializes two starts and releases the winning lease", async () => {
  const { env, paused } = fixture();
  const results = await Promise.allSettled([runBackup(env, "u", "2027-01-02"), runBackup(env, "u", "2027-01-02")]);
  expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(paused.size).toBe(0);
  await runBackup(env, "u", "2027-01-02");
  expect(await checked(env.BACKUPS!, env.INSTALLATION_ID!)).toHaveLength(2);
});

it.each(["user", "lease", "copy", "check", "publish"])("recovers after failure at %s", async (step) => {
  const { env, bucket, paused } = fixture();
  const original = await runBackup(env, "u", "2027-01-01");
  let failed = false;
  let leases = 0;
  bucket.before = (operation) => {
    if (failed) return;
    if (operation.startsWith("put ") && operation.endsWith("/lease")) leases++;
    if (
      (step === "user" && operation.startsWith("head ")) ||
      (step === "lease" && leases === 2) ||
      (step === "copy" && operation.startsWith("put ") && operation.includes("/parts/")) ||
      (step === "check" && operation.startsWith("get ") && operation.includes("/parts/")) ||
      (step === "publish" && operation.startsWith("put ") && operation.includes("/checked/"))
    ) {
      failed = true;
      throw new Error("private");
    }
  };
  await expect(runBackup(env, "u", "2027-01-02")).rejects.toThrow();
  expect(failed).toBe(true);
  expect(paused.size).toBe(0);
  expect(await checked(env.BACKUPS!, env.INSTALLATION_ID!)).toEqual([original]);
  await verify(env.BACKUPS!, original);
  await runBackup(env, "u", "2027-01-02");
});

it("retries within the local window after the skipped hour and stops at 05:00", async () => {
  const { env, bucket } = fixture();
  bucket.before = (op) => {
    if (op.startsWith("put ")) throw new Error("unavailable");
  };
  await expect(nightly(env, new Date("2027-03-28T01:17:00Z"))).rejects.toThrow();
  bucket.before = () => {};
  await nightly(env, new Date("2027-03-28T02:17:00Z"));
  await nightly(env, new Date("2027-03-29T03:17:00Z"));
  expect((await checked(env.BACKUPS!, env.INSTALLATION_ID!)).map((m) => m.day)).toEqual(["2027-03-28"]);
});

it("never publishes when a write already in flight changes D1 during the copy", async () => {
  const { env, d1 } = fixture();
  env.ChannelDO = {
    getByName: () => ({
      pauseBackup: async () => {},
      readBackup: async () => {
        d1.exec("UPDATE bots SET name='Later' WHERE id='b'");
        return { tables: [] };
      },
      resumeBackup: async () => {},
    }),
  } as never;
  await expect(runBackup(env, "u", "2027-01-02")).rejects.toThrow();
  expect(await checked(env.BACKUPS!, env.INSTALLATION_ID!)).toHaveLength(0);
});
