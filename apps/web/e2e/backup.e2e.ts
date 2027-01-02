import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vite-plus/test";
import { startServers } from "./servers";

it("does not expose backups on the hosted Worker", async () => {
  const server = await startServers({ webPort: 3896, fakePort: 4896 });
  try {
    for (const [method, path] of [
      ["GET", ""],
      ["GET", "/abc"],
      ["POST", ""],
    ])
      expect((await fetch(server.webUrl + "/api/backups" + path, { method })).status).toBe(404);
  } finally {
    server.stop();
  }
});

it("checks a private copy on the local Worker after setup", async () => {
  const server = await startServers({
    webPort: 3897,
    fakePort: 4897,
    env: { DUCKBOT_INSTALLATION: "duckbot-0123456789ab", OWNER_SETUP: "pending" },
  });
  try {
    const { webUrl, stateDir } = server;
    const code = "test-only-code";
    for (const file of readdirSync(stateDir, { recursive: true, withFileTypes: true })) {
      if (!file.isFile() || !file.name.endsWith(".sqlite")) continue;
      const db = new DatabaseSync(join(file.parentPath, file.name));
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='session'").get()) {
        db.exec(
          "CREATE TABLE owner_setup(id INTEGER PRIMARY KEY,code_hash TEXT NOT NULL,expires_at INTEGER NOT NULL,attempts_left INTEGER NOT NULL,used_at INTEGER)",
        );
        db.prepare("INSERT INTO owner_setup VALUES(1,?,unixepoch()+900,5,NULL)").run(
          createHash("sha256").update(code).digest("hex"),
        );
      }
      db.close();
    }
    const post = (path: string, body: object, cookie = "") =>
      fetch(webUrl + path, {
        method: "POST",
        headers: { origin: webUrl, "content-type": "application/json", cookie },
        body: JSON.stringify(body),
      });
    const login = { email: "owner@example.com", password: "example-password" };
    expect((await post("/api/setup", { ...login, code, timezone: "Asia/Jakarta" })).status).toBe(200);
    const signed = await post("/api/auth/sign-in/email", login);
    expect(signed.status).toBe(200);
    const cookie = signed.headers.get("set-cookie")!.split(";")[0]!;
    const path = "/api/backups";
    expect((await post(path, {})).status).toBe(403);
    const saved = await post(path, {}, cookie);
    expect(saved.status).toBe(201);
    const summary = (await saved.json()) as { id: string };
    expect(summary.id).toBeTruthy();
    for (const suffix of ["", "/" + summary.id]) {
      expect((await fetch(webUrl + path + suffix)).status).toBe(403);
      const result = await fetch(webUrl + path + suffix, { headers: { cookie } });
      expect(await result.json()).toEqual(suffix ? summary : [summary]);
    }
  } finally {
    server.stop();
  }
});
