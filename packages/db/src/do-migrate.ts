/**
 * Durable Object SQLite migrator. Migrations come from drizzle-kit (`migrations/<do>/*.sql`)
 * embedded by `scripts/embed-migrations.ts` into `src/<do>/migrations.gen.ts`, so no bundler
 * rule for `.sql` files is needed. Runs once per DO wake; already applied tags are skipped.
 */

export interface DoMigration {
  tag: string;
  sql: string;
}

/** The subset of `DurableObjectStorage` the migrator needs. */
export interface DoSqlStorage {
  sql: { exec(query: string, ...bindings: unknown[]): { toArray(): unknown[] } };
  transactionSync<T>(fn: () => T): T;
}

const TABLE = "__duckbot_migrations";

export function migrateDurableObject(storage: DoSqlStorage, migrations: ReadonlyArray<DoMigration>): string[] {
  storage.sql.exec(`CREATE TABLE IF NOT EXISTS ${TABLE} (tag TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)`);
  const applied = new Set(
    (storage.sql.exec(`SELECT tag FROM ${TABLE}`).toArray() as Array<{ tag: string }>).map((r) => r.tag),
  );
  const ran: string[] = [];
  for (const m of migrations) {
    if (applied.has(m.tag)) continue;
    storage.transactionSync(() => {
      for (const statement of m.sql.split("--> statement-breakpoint")) {
        const trimmed = statement.trim();
        if (trimmed) storage.sql.exec(trimmed);
      }
      storage.sql.exec(`INSERT INTO ${TABLE} (tag, applied_at) VALUES (?, ?)`, m.tag, Date.now());
    });
    ran.push(m.tag);
  }
  return ran;
}
