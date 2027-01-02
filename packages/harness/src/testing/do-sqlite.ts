import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { migrateDurableObject, type DoMigration } from "@duckbot/db";
import { drizzle, type DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";

/**
 * Test-only stand-in for Durable Object SQLite storage (`ctx.storage`) on `node:sqlite`, so the
 * Memory and Proactivity components run their real SQL (drizzle `durable-sqlite`) in Vitest.
 */

class Cursor {
  private index = 0;
  constructor(
    private readonly rows: Array<Record<string, unknown>>,
    readonly columnNames: string[],
  ) {}
  toArray() {
    return this.rows;
  }
  one() {
    return this.rows[0];
  }
  next() {
    const value = this.rows[this.index];
    this.index += 1;
    return value === undefined ? { done: true, value: undefined } : { done: false, value };
  }
  raw() {
    const rows = this.rows.map((r) => this.columnNames.map((c) => r[c]));
    return { toArray: () => rows };
  }
  [Symbol.iterator]() {
    return this.rows[Symbol.iterator]();
  }
}

export function tableNames(db: DatabaseSync): string[] {
  return db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((r) => String(r.name));
}

export function fakeDoStorage(db = new DatabaseSync(":memory:")) {
  const exec = (query: string, ...bindings: unknown[]) => {
    // Durable Objects refuse more, but `node:sqlite` does not.
    if (bindings.length > 100) throw new Error("too many SQL variables");
    const stmt = db.prepare(query);
    const params = bindings.map((b) => (typeof b === "boolean" ? (b ? 1 : 0) : b)) as SQLInputValue[];
    const columns = stmt.columns().map((c) => c.name);
    if (columns.length > 0) return new Cursor(stmt.all(...params) as Array<Record<string, unknown>>, columns);
    stmt.run(...params);
    return new Cursor([], []);
  };
  const values = new Map<string, unknown>();
  return {
    sql: { exec },
    kv: {
      get: <T>(key: string) => structuredClone(values.get(key)) as T | undefined,
      put: (key: string, value: unknown) => void values.set(key, structuredClone(value)),
      delete: (key: string) => values.delete(key),
      list: () => values.entries(),
    },
    async sync() {},
    async deleteAlarm() {},
    async deleteAll() {
      for (const name of tableNames(db)) db.exec(`DROP TABLE IF EXISTS "${name}"`);
      values.clear();
    },
    transactionSync<T>(fn: () => T): T {
      db.exec("SAVEPOINT tx");
      try {
        const out = fn();
        db.exec("RELEASE tx");
        return out;
      } catch (error) {
        db.exec("ROLLBACK TO tx");
        db.exec("RELEASE tx");
        throw error;
      }
    },
    db,
  };
}

/** A migrated drizzle database over fake DO storage. */
export function testDoDb<S extends Record<string, unknown>>(
  schema: S,
  migrations: ReadonlyArray<DoMigration>,
): DrizzleSqliteDODatabase<S> {
  const storage = fakeDoStorage();
  migrateDurableObject(storage, migrations);
  return drizzle(storage as unknown as DurableObjectStorage, { schema });
}
