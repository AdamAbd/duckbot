import { DatabaseSync } from "node:sqlite";
import { expect, it, vi } from "vite-plus/test";
import { fakeDoStorage } from "../testing/do-sqlite";
import { backupPage, gateBackup, pause, resume } from "./backup";

it.each(["release", "expiry"])("keeps events through a restart until %s", async (end) => {
  vi.useFakeTimers();
  try {
    const storage = fakeDoStorage() as never;
    const lease = { id: "one", until: Date.now() + 90000 };
    pause(storage, lease);
    expect(() => pause(storage, { ...lease, id: "two" })).toThrow();
    const calls: string[] = [];
    class ObjectAfterRestart {
      ctx = { storage };
      env = { BACKUPS: {} };
      async webSocketMessage() {
        calls.push("message");
      }
      async alarm() {
        calls.push("alarm");
      }
      async heartbeat() {
        calls.push("heartbeat");
      }
    }
    gateBackup(ObjectAfterRestart.prototype);
    const object = new ObjectAfterRestart();
    const tasks = [object.webSocketMessage(), object.alarm(), object.heartbeat()];
    resume(storage, "two");
    await vi.advanceTimersByTimeAsync(500);
    expect(calls).toEqual([]);
    if (end === "release") resume(storage, "one");
    await vi.advanceTimersByTimeAsync(end === "release" ? 500 : 90000);
    await Promise.all(tasks);
    expect(calls).toEqual(["message", "alarm", "heartbeat"]);
  } finally {
    vi.useRealTimers();
  }
});
it("copies a long history, an unfinished Turn, alarm and KV without push tokens", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE messages(id INTEGER PRIMARY KEY,body TEXT); WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<10001) INSERT INTO messages SELECT i,'chat' FROM n; CREATE TABLE turns(status TEXT); INSERT INTO turns VALUES('running'); CREATE TABLE push_subscriptions(token TEXT); INSERT INTO push_subscriptions VALUES('private')",
  );
  const storage = { ...fakeDoStorage(db), getAlarm: async () => 123 };
  storage.kv.put("folder:a", "folder");
  pause(storage as never, { id: "a", until: Date.now() + 90000 });
  const target = new DatabaseSync(":memory:");
  target.exec("CREATE TABLE messages(id INTEGER PRIMARY KEY,body TEXT);CREATE TABLE turns(status TEXT)");
  let cursor: string | undefined;
  const other: unknown[] = [];
  do {
    const page = await backupPage(storage as never, "a", cursor);
    expect(JSON.stringify(page)).not.toContain("private");
    for (const { name, rows } of page.tables) {
      if (name === "messages" || name === "turns")
        for (const row of rows)
          target
            .prepare(
              "INSERT INTO " +
                name +
                " VALUES (" +
                Object.keys(row)
                  .map(() => "?")
                  .join(",") +
                ")",
            )
            .run(...(Object.values(row) as string[]));
      else other.push(...rows);
    }
    cursor = page.next;
  } while (cursor);
  for (const table of ["messages", "turns"])
    expect(target.prepare("SELECT * FROM " + table).all()).toEqual(db.prepare("SELECT * FROM " + table).all());
  expect(JSON.stringify(other)).toContain("folder:a");
  expect(JSON.stringify(other)).toContain("123");
});

it("keeps the original alarm when a waiting chat needs a wake-up", async () => {
  const storage = { ...fakeDoStorage(), getAlarm: async () => 90000 };
  pause(storage as never, { id: "copy", until: Date.now() + 60000 }, null);
  const page = await backupPage(storage as never, "copy");
  expect(page.tables.find((table) => table.name === "@alarm")?.rows).toEqual([{ alarm: null }]);
});

it("pages platform tables without rowid, including composite primary keys", async () => {
  const storage = { ...fakeDoStorage(), getAlarm: async () => null };
  storage.db.exec(`CREATE TABLE cf_agents_state(scope TEXT, seq INTEGER, PRIMARY KEY(scope,seq)) WITHOUT ROWID;
 WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<1100)
 INSERT INTO cf_agents_state SELECT 'bot',i FROM n;`);
  pause(storage as never, { id: "snapshot", until: Date.now() + 90000 });
  const first = await backupPage(storage as never, "snapshot");
  const next = await backupPage(storage as never, "snapshot", first.next);
  expect(first.tables[0]!.rows).toHaveLength(1000);
  expect(next.tables[0]!.rows).toHaveLength(100);
  expect(next.tables[0]!.rows[0]).toEqual({ scope: "bot", seq: 1001 });
});

it("excludes FTS5 virtual table, shadow tables, and backfill state from backup pages", async () => {
  const storage = { ...fakeDoStorage(), getAlarm: async () => null };
  storage.db.exec(`
    CREATE TABLE messages (id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, role TEXT NOT NULL, parts TEXT NOT NULL, seq INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE VIRTUAL TABLE messages_fts USING fts5(content, thread_id UNINDEXED, message_id UNINDEXED, tokenize = 'unicode61 remove_diacritics 2');
    CREATE TABLE messages_fts_state (id INTEGER PRIMARY KEY CHECK (id = 1), last_rowid INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE messages_fts_dirty (msg_rowid INTEGER PRIMARY KEY);
    INSERT INTO messages VALUES ('m1', 'main', 'user', '[{"type":"text","content":"hello world"}]', 1, 100);
    INSERT INTO messages_fts (rowid, content, thread_id, message_id) SELECT rowid, 'hello world', 'main', 'm1' FROM messages;
    INSERT INTO messages_fts_state VALUES (1, 1, 1);
    INSERT INTO messages_fts_dirty VALUES (1);
  `);
  pause(storage as never, { id: "fts", until: Date.now() + 90000 });
  const names: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await backupPage(storage as never, "fts", cursor);
    for (const table of page.tables) names.push(table.name);
    cursor = page.next;
  } while (cursor);
  expect(names).toContain("messages");
  expect(names.some((n) => n === "messages_fts" || n.startsWith("messages_fts_"))).toBe(false);
});
