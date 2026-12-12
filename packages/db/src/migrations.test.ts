import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vite-plus/test";
import { migrations as botAgentMigrations } from "./bot-agent/migrations.gen";
import { migrateDurableObject, type DoSqlStorage } from "./do-migrate";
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

describe("D1 migrations", () => {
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
