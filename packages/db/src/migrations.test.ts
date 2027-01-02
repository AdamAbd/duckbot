import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vite-plus/test";
import { migrations as botAgentMigrations } from "./bot-agent/migrations.gen";
import { migrations as channelMigrations } from "./channel/migrations.gen";
import { migrateDurableObject, type DoSqlStorage } from "./do-migrate";
import { migrations as groupMigrations } from "./group/migrations.gen";
import { migrations as userHubMigrations } from "./user-hub/migrations.gen";

/** Adapt node:sqlite to the DO storage subset the migrator uses. */
function fakeStorage(db: DatabaseSync): DoSqlStorage {
  return {
    sql: {
      exec(query, ...bindings) {
        const stmt = db.prepare(query);
        const isRead = /^\s*select/i.test(query);
        const rows = isRead ? stmt.all(...(bindings as never[])) : (stmt.run(...(bindings as never[])), []);
        return { toArray: () => rows };
      },
    },
    transactionSync(fn) {
      db.exec("BEGIN");
      try {
        const out = fn();
        db.exec("COMMIT");
        return out;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

function tables(db: DatabaseSync): string[] {
  return (
    db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as Array<{ name: string }>
  )
    .map((r) => r.name)
    .filter((n) => !n.startsWith("sqlite_"));
}

describe("Durable Object migrations", () => {
  it("apply the BotAgent schema once and are idempotent", () => {
    const db = new DatabaseSync(":memory:");
    const storage = fakeStorage(db);
    expect(migrateDurableObject(storage, botAgentMigrations)).toEqual(botAgentMigrations.map((m) => m.tag));
    expect(botAgentMigrations.length).toBeGreaterThanOrEqual(2);
    expect(migrateDurableObject(storage, botAgentMigrations)).toEqual([]);
    expect(tables(db)).toEqual(
      expect.arrayContaining([
        "messages",
        "approvals",
        "routines",
        "runs",
        "tasks",
        "memory_changelog",
        "usage_daily",
        "turns",
        "turn_chunks",
        "work_steps",
      ]),
    );
  });

  it("apply the UserHub schema", () => {
    const db = new DatabaseSync(":memory:");
    migrateDurableObject(fakeStorage(db), userHubMigrations);
    expect(tables(db)).toEqual(
      expect.arrayContaining([
        "secrets",
        "secret_requests",
        "desk_items",
        "vendors",
        "apps",
        "mcp_servers",
        "external_secrets",
      ]),
    );
    // Vault table never stores plaintext.
    const cols = (db.prepare("PRAGMA table_info(secrets)").all() as Array<{ name: string }>).map((c) => c.name);
    expect(cols).not.toContain("value");
    const ext = (db.prepare("PRAGMA table_info(external_secrets)").all() as Array<{ name: string }>).map((c) => c.name);
    expect(ext).not.toContain("value");
    expect(ext).not.toContain("ciphertext");
  });
});

describe("Limit warnings migration", () => {
  const before = userHubMigrations.slice(
    0,
    userHubMigrations.findIndex((m) => m.tag === "0006_limit_warnings"),
  );
  const savedAfter = (...inserts: string[]) => {
    const db = new DatabaseSync(":memory:");
    const storage = fakeStorage(db);
    migrateDurableObject(storage, before);
    for (const insert of inserts) db.exec(insert);
    migrateDurableObject(storage, userHubMigrations);
    const row = db.prepare("SELECT value FROM settings WHERE key = 'notifications'").get() as
      | { value: string }
      | undefined;
    return row && (JSON.parse(row.value) as unknown);
  };
  const setting = (key: string, value: unknown) =>
    `INSERT INTO settings (key, value, updated_at) VALUES ('${key}', '${JSON.stringify(value)}', 1)`;

  it("writes nothing for a new account", () => {
    expect(savedAfter()).toBeUndefined();
  });
  it("keeps the switch off for an account that never changed it", () => {
    expect(savedAfter(setting("timezone", "Asia/Jakarta"))).toEqual({ usageWarning: false });
    expect(savedAfter(setting("notifications", { needsYou: false }))).toEqual({ needsYou: false, usageWarning: false });
  });
  it.each([true, false])("keeps a saved switch: %s", (usageWarning) => {
    const saved = { needsYou: true, usageWarning };
    expect(savedAfter(setting("notifications", saved))).toEqual(saved);
  });
});

describe("App tool class migration (#187)", () => {
  it("removes only a saved `read`, because the tool can be `destructive` now", () => {
    const db = new DatabaseSync(":memory:");
    const storage = fakeStorage(db);
    const at = botAgentMigrations.findIndex((m) => m.tag === "0011_reclassify_app_tools");
    migrateDurableObject(storage, botAgentMigrations.slice(0, at));
    db.exec(
      "INSERT INTO app_tool_classes (slug, toolkit, action_class, updated_at) VALUES ('GOOGLEBIGQUERY_APPROVE_QUERY_TEMPLATE', 'googlebigquery', 'read', 1), ('GMAIL_CREATE_DRAFT', 'gmail', 'destructive', 1)",
    );
    migrateDurableObject(storage, botAgentMigrations);
    expect(db.prepare("SELECT slug FROM app_tool_classes").all()).toEqual([{ slug: "GMAIL_CREATE_DRAFT" }]);
  });
});

describe("Idempotency key migration", () => {
  it.each([
    [
      "group_messages",
      groupMigrations,
      "INSERT INTO group_messages (id, seq, author_kind, text, kind, cards, chips, created_at) VALUES (?, 1, 'user', 'Hi', 'normal', '[]', '[]', 1)",
    ],
    [
      "channel_posts",
      channelMigrations,
      "INSERT INTO channel_posts (id, thread_id, seq, author_kind, markdown, attachments, cards, created_at) VALUES (?, 't', 1, 'user', 'Hi', '[]', '[]', 1)",
    ],
  ] as const)("keeps the saved rows of %s and refuses a used key", (table, migrations, insert) => {
    const db = new DatabaseSync(":memory:");
    const storage = fakeStorage(db);
    migrateDurableObject(storage, migrations.slice(0, 1));
    db.prepare(insert).run("old_1");
    db.prepare(insert).run("old_2");
    migrateDurableObject(storage, migrations);
    expect(db.prepare(`SELECT id, idempotency_key AS key FROM ${table} ORDER BY id`).all()).toEqual([
      { id: "old_1", key: null },
      { id: "old_2", key: null },
    ]);
    const use = db.prepare(`UPDATE ${table} SET idempotency_key = 'key-number-1' WHERE id = ?`);
    use.run("old_1");
    expect(() => use.run("old_2")).toThrow(/UNIQUE/);
  });
});

describe("Problem migration (#278)", () => {
  it.each([
    [
      "group_messages",
      groupMigrations,
      "INSERT INTO group_messages (id, seq, author_kind, text, kind, cards, chips, created_at) VALUES ('old_1', 1, 'system', 'Hi', 'notice', '[]', '[]', 1)",
    ],
    [
      "channel_posts",
      channelMigrations,
      "INSERT INTO channel_posts (id, thread_id, seq, author_kind, markdown, attachments, cards, created_at) VALUES ('old_1', 't', 1, 'system', 'Hi', '[]', '[]', 1)",
    ],
  ] as const)("keeps the saved rows of %s without a problem", (table, migrations, insert) => {
    const db = new DatabaseSync(":memory:");
    const storage = fakeStorage(db);
    migrateDurableObject(storage, migrations.slice(0, 4));
    db.exec(insert);
    expect(migrateDurableObject(storage, migrations)).toHaveLength(migrations.length - 4);
    expect(db.prepare(`SELECT id, problem FROM ${table}`).all()).toEqual([{ id: "old_1", problem: null }]);
  });
});

describe("D1 migrations", () => {
  it("0008 gives each Bot that exists a tint, and a second run changes nothing (#49)", () => {
    const dir = new URL("../migrations/d1/", import.meta.url);
    const read = (f: string) => readFileSync(new URL(f, dir), "utf8").replaceAll("--> statement-breakpoint", "");
    const files = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort();
    const at = files.findIndex((f) => f.startsWith("0008_"));
    const db = new DatabaseSync(":memory:");
    for (const f of files.slice(0, at)) db.exec(read(f));
    for (const user of ["u1", "u2"])
      db.exec(`INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
        VALUES ('${user}', 'A', '${user}@example.com', 1, 1, 1)`);
    const add = db.prepare(
      "INSERT INTO bots (id, user_id, slug, name, role, created_at) VALUES (?1, ?2, ?1, 'Bot', 'specialist', ?3)",
    );
    // Two Bots have the same time, and the newest Bot is the first row.
    for (const n of [9, 1, 2, 3, 4, 5, 6, 7, 8]) add.run(`b${n}`, "u1", n === 3 ? 2 : n);
    add.run("other", "u2", 5);
    db.exec(read(files[at]!));
    const tints = () => db.prepare("SELECT id, tint FROM bots ORDER BY id").all();
    const first = tints();
    expect(first.map((r) => `${String(r["id"])} ${String(r["tint"])}`)).toEqual([
      "b1 chief-of-staff",
      "b2 research-bot",
      "b3 code-bot",
      "b4 blue",
      "b5 violet",
      "b6 pink",
      "b7 cyan",
      "b8 yellow",
      "b9 chief-of-staff",
      "other chief-of-staff",
    ]);
    db.exec(read(files[at]!).slice(read(files[at]!).indexOf("UPDATE")));
    expect(tints()).toEqual(first);
  });

  it("apply cleanly and contain no Workspace or organization tables (ADR 0006)", () => {
    const dir = new URL("../migrations/d1/", import.meta.url);
    const db = new DatabaseSync(":memory:");
    for (const f of readdirSync(dir)
      .filter((x: string) => x.endsWith(".sql"))
      .sort()) {
      db.exec(readFileSync(new URL(f, dir), "utf8").replaceAll("--> statement-breakpoint", ""));
    }
    const names = tables(db);
    expect(names).toEqual(expect.arrayContaining(["user", "session", "account", "verification", "bots", "desktops"]));
    expect(names.some((n) => /organization|workspace|team|member$/.test(n))).toBe(false);
  });
});

describe("Chat position", () => {
  it.each([
    [
      "messages",
      botAgentMigrations,
      "parts",
      "reactions",
      "INSERT INTO messages (id,thread_id,role,parts,seq,created_at) VALUES ('m','main','user','[]',1,1)",
    ],
    [
      "group_messages",
      groupMigrations,
      "text",
      "group_reactions",
      "INSERT INTO group_messages (id,seq,author_kind,text,kind,cards,chips,created_at) VALUES ('m',1,'user','Hi','normal','[]','[]',1)",
    ],
    [
      "channel_posts",
      channelMigrations,
      "markdown",
      "channel_reactions",
      "INSERT INTO channel_posts (id,thread_id,seq,author_kind,markdown,attachments,cards,created_at) VALUES ('m','t',1,'user','Hi','[]','[]',1)",
    ],
  ] as const)("tracks changes to %s", (table, migrations, column, reactions, insert) => {
    const db = new DatabaseSync(":memory:");
    migrateDurableObject(fakeStorage(db), migrations);
    const position = () => db.prepare("SELECT position FROM chat_position").get()?.["position"];
    const changes = [
      insert,
      `UPDATE ${table} SET ${column}='edited'`,
      `INSERT INTO ${reactions} (message_id,author,emoji${table === "messages" ? ",created_at" : ""}) VALUES ('m','user','👍'${table === "messages" ? ",1" : ""})`,
      `DELETE FROM ${reactions}`,
      `DELETE FROM ${table}`,
    ];
    if (table === "messages")
      changes.push(
        "INSERT INTO turns (run_id,thread_id,origin,status,started_at) VALUES ('r','main','user','working',1)",
        "UPDATE turns SET status='done'",
      );
    for (const sql of changes) {
      const before = position();
      db.exec(sql);
      expect(position()).not.toBe(before);
    }
  });
});

it("0030 preserves allowed senders and gives one verified domain to one User", () => {
  const dir = new URL("../migrations/d1/", import.meta.url);
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".sql") && f < "0030")
    .sort())
    db.exec(readFileSync(new URL(file, dir), "utf8"));
  for (const user of ["alice", "bob"])
    db.exec(`INSERT INTO user (id,name,email,email_verified,created_at,updated_at) VALUES ('${user}','A','${user}@example.com',1,1,1);
 INSERT INTO email_settings(user_id,handle,allowed_senders) VALUES ('${user}','${user}','["friend@example.org"]');`);
  db.exec(readFileSync(new URL("0030_email_domain.sql", dir), "utf8"));
  expect(db.prepare("SELECT allowed_senders, email_domain FROM email_settings WHERE user_id='alice'").get()).toEqual({
    allowed_senders: '["friend@example.org"]',
    email_domain: null,
  });
  db.exec("UPDATE email_settings SET email_domain='mail.example.com' WHERE user_id='alice'");
  expect(() => db.exec("UPDATE email_settings SET email_domain='mail.example.com' WHERE user_id='bob'")).toThrow(
    /unique/i,
  );
});

describe("Chat search FTS migration (0019)", () => {
  it("creates messages_fts, state, dirty queue, and keeps them in sync on update and delete", () => {
    const db = new DatabaseSync(":memory:");
    const storage = fakeStorage(db);
    const at = botAgentMigrations.findIndex((m) => m.tag === "0019_chat_search_fts");
    expect(at).toBeGreaterThan(0);
    migrateDurableObject(storage, botAgentMigrations.slice(0, at));
    db.exec(
      "INSERT INTO messages (id, thread_id, role, parts, seq, created_at) VALUES ('old_1', 'main', 'user', '[{\"type\":\"text\",\"content\":\"rapat anggaran\"}]', 1, 100)",
    );
    migrateDurableObject(storage, botAgentMigrations);
    expect(tables(db)).toEqual(expect.arrayContaining(["messages_fts", "messages_fts_state", "messages_fts_dirty"]));
    // Insert queues dirty rowid.
    db.exec(
      "INSERT INTO messages (id, thread_id, role, parts, seq, created_at) VALUES ('m_2', 'main', 'user', '[{\"type\":\"text\",\"content\":\"café invoice\"}]', 2, 200)",
    );
    const row2 = db.prepare("SELECT rowid FROM messages WHERE id = 'm_2'").get() as { rowid: number };
    expect(db.prepare("SELECT msg_rowid FROM messages_fts_dirty").all()).toEqual([{ msg_rowid: row2.rowid }]);
    // Simulate indexing row2, then update parts (e.g. Secret redaction): trigger must remove old text from FTS immediately.
    db.prepare("INSERT INTO messages_fts (rowid, content, thread_id, message_id) VALUES (?, ?, 'main', 'm_2')").run(
      row2.rowid,
      "café invoice secret_token_xyz",
    );
    db.prepare("DELETE FROM messages_fts_dirty WHERE msg_rowid = ?").run(row2.rowid);
    expect(db.prepare("SELECT message_id FROM messages_fts WHERE messages_fts MATCH '\"secret\"'").all()).toHaveLength(
      1,
    );
    db.prepare("UPDATE messages SET parts = ? WHERE id = 'm_2'").run(
      JSON.stringify([{ type: "text", content: "café invoice [REDACTED]" }]),
    );
    expect(db.prepare("SELECT message_id FROM messages_fts WHERE messages_fts MATCH '\"secret\"'").all()).toEqual([]);
    expect(db.prepare("SELECT msg_rowid FROM messages_fts_dirty").all()).toEqual([{ msg_rowid: row2.rowid }]);
    // Delete removes from both FTS and dirty queue.
    db.prepare("INSERT INTO messages_fts (rowid, content, thread_id, message_id) VALUES (?, ?, 'main', 'm_2')").run(
      row2.rowid,
      "café invoice",
    );
    db.prepare("DELETE FROM messages WHERE id = 'm_2'").run();
    expect(db.prepare("SELECT message_id FROM messages_fts WHERE messages_fts MATCH '\"cafe\"'").all()).toEqual([]);
    expect(db.prepare("SELECT msg_rowid FROM messages_fts_dirty").all()).toEqual([]);
  });
});
