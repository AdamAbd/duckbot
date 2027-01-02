const { createHash, randomBytes } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const { digest } = require("./release.cjs");

function database(api, id) {
  const path = "d1/database/" + id;
  async function query(sql, params = []) {
    const [result] = await api(path + "/query", "POST", { sql, params });
    if (!result?.success) throw new Error();
    return result;
  }
  async function migrate(files, send) {
    const migrations = [...files].filter(([name]) => /^packages\/db\/migrations\/d1\/\d{4}_\w+\.sql$/.test(name));
    if (!migrations.length) throw new Error();
    const names = migrations.map(([name]) => name.split("/").pop());
    async function applied() {
      const tables = await query("SELECT name FROM sqlite_master WHERE type='table' AND name='d1_migrations'");
      if (!tables.results.length) return false;
      const journal = await query("SELECT name FROM d1_migrations ORDER BY id");
      if (journal.results.length !== names.length || journal.results.some((row, i) => row.name !== names[i]))
        throw new Error();
      return true;
    }
    // D1 import rolls back the entire file on failure. Include the journal in that transaction.
    if (await applied()) return names.length;
    const sql = [
      "CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL);",
    ];
    migrations.forEach(([, bytes], i) => {
      sql.push(bytes.toString(), "\n;\nINSERT INTO d1_migrations(name) VALUES ('" + names[i] + "');");
    });
    sql.push(
      "CREATE TABLE owner_setup (id INTEGER PRIMARY KEY CHECK(id=1), code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts_left INTEGER NOT NULL, used_at INTEGER);",
    );
    const data = Buffer.from(sql.join("\n"));
    const etag = createHash("md5").update(data).digest("hex");
    const start = await api(path + "/import", "POST", { action: "init", etag });
    if (start.upload_url) {
      const url = new URL(start.upload_url);
      if (url.protocol !== "https:" || !url.hostname.endsWith(".r2.cloudflarestorage.com")) throw new Error();
      const response = await send(url.href, { method: "PUT", body: data }, 90000);
      if (!response.ok) throw new Error();
    }
    let job = await api(path + "/import", "POST", { action: "ingest", etag, filename: start.filename });
    for (let i = 0; i < 60 && job.status !== "complete"; i++) {
      if (!job.at_bookmark || job.status === "error") throw new Error();
      await delay(1000);
      job = await api(path + "/import", "POST", { action: "poll", current_bookmark: job.at_bookmark });
    }
    if (job.status !== "complete" || !job.success || !(await applied())) throw new Error();
    return names.length;
  }
  async function setupCode(rotate = false) {
    const code = randomBytes(20).toString("base64url");
    // A lost response may leave an undisclosed code. Replace only an unused challenge.
    const result = await query(
      rotate
        ? "UPDATE owner_setup SET code_hash=?,expires_at=unixepoch()+900,attempts_left=5 WHERE id=1"
        : `INSERT INTO owner_setup(id,code_hash,expires_at,attempts_left)
      VALUES(1,?,unixepoch()+900,5) ON CONFLICT(id) DO UPDATE SET
      code_hash=excluded.code_hash,expires_at=excluded.expires_at,attempts_left=5 WHERE used_at IS NULL`,
      [digest(code)],
    );
    if (result.meta.changes !== 1) throw new Error();
    return code;
  }
  return { migrate, setupCode };
}
module.exports = { database };
