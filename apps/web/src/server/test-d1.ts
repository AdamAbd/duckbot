import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const MIGRATIONS = join(import.meta.dirname, "../../../../packages/db/migrations/d1");

/** Tests only: the real statements and D1 migrations on `node:sqlite`. `binding` is the D1 binding of the Worker. */
export function testD1() {
  const d1 = new DatabaseSync(":memory:");
  for (const file of readdirSync(MIGRATIONS).sort()) {
    if (file.endsWith(".sql")) d1.exec(readFileSync(join(MIGRATIONS, file), "utf8"));
  }
  const statement = (query: string, values: unknown[] = []) => {
    const rows = () => d1.prepare(query).all(...(values as string[]));
    return {
      bind: (...next: unknown[]) => statement(query, next),
      run: async () => {
        const result = d1.prepare(query).run(...(values as string[]));
        return { ...result, meta: { changes: Number(result.changes) } };
      },
      first: async () => rows()[0] ?? null,
      all: async () => ({ results: rows() }),
      raw: async () => {
        const prepared = d1.prepare(query);
        prepared.setReturnArrays(true);
        return prepared.all(...(values as string[]));
      },
      rows,
    };
  };
  const binding = {
    prepare: (query: string) => statement(query),
    /** One transaction, as on D1. */
    batch: async (list: Array<ReturnType<typeof statement>>) => {
      d1.exec("BEGIN");
      try {
        const results = list.map((s) => ({ results: s.rows() }));
        d1.exec("COMMIT");
        return results;
      } catch (error) {
        d1.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return { d1, binding };
}
