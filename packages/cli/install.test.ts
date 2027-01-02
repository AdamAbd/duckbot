import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, generateKeyPairSync } from "node:crypto";
import { expect, it } from "vite-plus/test";
import { checkAccount } from "./account.cjs";
import { installations } from "./installation.cjs";
import { buildRelease } from "./build-release.cjs";
import { checkRelease } from "./release.cjs";

const root = "apps/web/.cloudflare/output/v1/workers/default/";
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const { archive, pin } = buildRelease(
  "1.2.3",
  [
    [
      root + "worker.config.json",
      Buffer.from(
        JSON.stringify({
          manifest: { mainModule: "index.js" },
          env: {
            RELEASE_VERSION: { type: "text", value: "1.2.3" },
            ENVIRONMENT: { type: "text", value: "production" },
          },
        }),
      ),
    ],
    [root + "bundle/index.js", Buffer.from("export default {}")],
    [root + "assets/app.js", Buffer.from("hello")],
    ["packages/db/migrations/d1/0000_init.sql", Buffer.from("CREATE TABLE sample(id INTEGER);")],
  ],
  privateKey,
);
const release = checkRelease(archive, pin, publicKey);
const token = "private-test-token";
const id = "a".repeat(32);
const uuid = "12345678-1234-1234-1234-123456789abc";
const date = "2027-01-01T01:02:03Z";

function cloud(home: string) {
  type Row = Record<string, unknown>;
  const tables: Record<string, Row[]> = {
    "d1/database": [],
    "storage/kv/namespaces": [],
    "r2/buckets": [],
    "vectorize/v2/indexes": [],
    "workers/scripts": [],
    "workers/durable_objects/namespaces": [],
  };
  const writes: string[] = [];
  const secrets: string[] = [];
  let migrated = false;
  const challenges: string[] = [];
  let bindings: Row[] = [];
  let fail = "";
  let output = "";
  let beforeConfirmation = false;
  const unsafe: string[] = [];
  const result = (value: unknown) => Response.json({ success: true, result: value });
  function stop(point: string) {
    if (fail === point) throw new Error(token);
  }
  async function request(url: string, init: RequestInit) {
    const { pathname, hostname } = new URL(url);
    const auth = new Headers(init.headers).get("authorization");
    if (init.redirect !== "error" || (beforeConfirmation && init.method !== "GET")) unsafe.push(pathname);
    if (hostname !== "api.cloudflare.com") {
      if (auth) unsafe.push(hostname);
      if (hostname.endsWith(".r2.cloudflarestorage.com")) return new Response();
      stop("check");
      if (pathname === "/api/health" && !new Headers(init.headers).has("Duckbot-Callback"))
        return Response.json({ ok: true, version: pin.version, migrations: "current", bindings: "ready", push: "on" });
      return new Response(null, {
        status:
          new Headers(init.headers).get("Duckbot-Callback")?.includes("invalid") && fail !== "callback" ? 403 : 204,
      });
    }
    const path = pathname.replace("/client/v4/", "").replace("accounts/" + id + "/", "");
    if (auth !== "Bearer " + (path.startsWith("workers/assets/") ? "assets" : token)) unsafe.push(path);
    if (path === "user/tokens/verify")
      return result({ status: "active", expires_on: new Date(Date.now() + 60000).toISOString() });
    if (path === "accounts") return result([{ id: fail === "wrong account" ? "b".repeat(32) : id, name: "Alex" }]);
    if (path === "workers/subdomain") return result({ subdomain: "example" });
    const body = typeof init.body === "string" ? JSON.parse(init.body) : {};
    if (init.method === "GET") {
      if (path === "r2/buckets") return result({ buckets: tables[path] });
      if (tables[path]) return result(tables[path]);
      if (path.endsWith("/secrets")) {
        if (!tables["workers/scripts"]?.some((row) => path === "workers/scripts/" + row.id + "/secrets"))
          return new Response(null, { status: 404 });
        stop("saved worker");
        return result(bindings.filter((b) => b.type === "secret_text"));
      }
      if (path.endsWith("/settings")) return result({ bindings: fail === "binding" ? bindings.slice(1) : bindings });
      if (path.startsWith("vectorize/"))
        return result(fail === "dimensions" ? { config: { dimensions: 12 } } : tables["vectorize/v2/indexes"]?.[0]);
      throw new Error(path);
    }
    const record = installations(home)
      .list()
      .find((item: { writer?: number }) => item.writer);
    if (!record) unsafe.push("record");
    const create = (key: string, row: Row) => {
      const identities: Record<string, string> = {
        "d1/database": "database",
        "r2/buckets": String(row.name).includes("-backups-") ? "backups" : "bucket",
        "storage/kv/namespaces": "kv",
        "vectorize/v2/indexes": "index",
        "workers/scripts": "worker",
      };
      const intent = record?.intents?.[identities[key]!];
      if (!intent || !JSON.stringify(row).includes(intent)) unsafe.push("intent");
      tables[key]!.push(row);
      writes.push(key);
      stop("after " + key);
      return result(row);
    };
    stop("before " + path);
    if (path === "d1/database") return create(path, { name: body.name, uuid });
    if (path.startsWith("d1/")) {
      if (record?.resourceIds.database !== uuid) unsafe.push("database");
      if (path.endsWith("/query")) {
        if (body.sql.startsWith("SELECT"))
          return result([{ success: true, results: migrated ? [{ name: "0000_init.sql" }] : [] }]);
        if (
          body.sql.startsWith("UPDATE owner_setup")
            ? !body.sql.includes("expires_at=unixepoch()+900,attempts_left=5 WHERE id=1") ||
              body.sql.includes("used_at")
            : !body.sql.includes("unixepoch()+900,5") || !body.sql.includes("WHERE used_at IS NULL")
        )
          unsafe.push("setup");
        challenges.push(body.params[0]);
        writes.push("code");
        return result([{ success: true, meta: { changes: 1 } }]);
      }
      if (body.action === "init")
        return result({ upload_url: "https://example.r2.cloudflarestorage.com/file", filename: "file" });
      migrated = true;
      writes.push("import");
      stop("migrations");
      return result({ success: true, status: "complete" });
    }
    if (path === "storage/kv/namespaces") return create(path, { title: body.title, id });
    if (path === "r2/buckets") return create(path, { name: body.name, creation_date: date });
    if (path === "vectorize/v2/indexes") return create(path, { ...body, created_on: date });
    if (path.endsWith("/assets-upload-session")) {
      stop("assets");
      return result({ jwt: "assets", buckets: [[body.manifest["/app.js"].hash]] });
    }
    if (path === "workers/assets/upload") return result({ jwt: "uploaded" });
    if (path.endsWith("/schedules") || path.endsWith("/subdomain")) {
      if (path.endsWith("/schedules") && (init.method !== "PUT" || body.length !== 1 || body[0].cron !== "17 * * * *"))
        unsafe.push("schedule");
      if (
        path.endsWith("/subdomain") &&
        (init.method !== "POST" || body.enabled !== true || body.previews_enabled !== false)
      )
        unsafe.push("address");
      stop("address");
      return result({});
    }
    if (init.body instanceof FormData) {
      const metadata = JSON.parse(await (init.body.get("metadata") as Blob).text());
      if (!init.body.has(metadata.main_module) || metadata.assets.jwt !== "uploaded") unsafe.push("bundle");
      if (
        metadata.assets.config.run_worker_first !== false ||
        !metadata.bindings.some((binding: Row) => binding.name === "OWNER_SETUP" && binding.text === "pending")
      )
        unsafe.push("open worker");
      if (metadata.bindings.find((binding: Row) => binding.name === "DB")?.database_id !== uuid)
        unsafe.push("D1 binding");
      const files = metadata.bindings.find((binding: Row) => binding.name === "R2");
      const backup = metadata.bindings.find((binding: Row) => binding.name === "BACKUPS");
      if (
        !backup ||
        backup.bucket_name === files.bucket_name ||
        !record?.resourceIds.backups ||
        !metadata.bindings.some(
          (binding: Row) => binding.name === "INSTALLATION_ID" && binding.text === record.installationId,
        )
      )
        unsafe.push("backup");
      const script = path.split("/")[2];
      stop("before workers/scripts");
      bindings = metadata.bindings.map((b: Row) => {
        if (b.type !== "secret_text") return b;
        secrets.push(String(b.text));
        return { name: b.name, type: b.type };
      });
      for (const name of metadata.migrations.new_sqlite_classes) {
        tables["workers/durable_objects/namespaces"]!.push({
          id: String(tables["workers/durable_objects/namespaces"]!.length).padStart(32, "0"),
          class: name,
          script,
        });
      }
      return create("workers/scripts", { id: script, tag: id, tags: metadata.tags });
    }
    throw new Error(path);
  }
  async function run(point = "", mode = "", answer = "y", checked = release) {
    fail = point;
    beforeConfirmation = true;
    output = "";
    const cancellation = new AbortController();
    const response = await checkAccount({
      cancelled: cancellation.signal,
      request,
      home,
      release: mode === "code" ? undefined : checked,
      mode,
      socket: async () => {
        stop("socket");
      },
      write: (line: string) => {
        output += line;
        if (fail === "interrupt" && line.includes("→ 3/7")) cancellation.abort();
        if (fail && line.includes("→ " + fail + "/7  ")) throw new Error(token);
      },
      ask: async (prompt: string, hidden: boolean) => {
        if (hidden) return token;
        if (!prompt.includes("(y/N)")) throw new Error(prompt);
        beforeConfirmation = false;
        return answer;
      },
    });
    output += "error" in response ? response.error : response.output;
    expect(unsafe).toEqual([]);
    expect(output).not.toContain(token);
    for (const value of secrets.slice(0, 4)) {
      expect(output).not.toContain(value);
      expect(JSON.stringify(installations(home).list())).not.toContain(value);
    }
    return output;
  }
  return { run, writes, secrets, tables, challenges };
}

it("requires confirmation and resumes a lost D1 response", async ({ onTestFinished }) => {
  const home = mkdtempSync(join(tmpdir(), "duckbot-install-"));
  onTestFinished(() => rmSync(home, { recursive: true }));
  const api = cloud(home);
  await api.run("", "", "");
  expect(installations(home).list()).toHaveLength(0);
  expect(await api.run("after d1/database")).toContain("npx duckbot deploy --resume");
  expect(await api.run("", "--resume")).toContain("works once");
  expect(api.writes.filter((key) => key === "d1/database")).toHaveLength(1);
});

it.for([
  "before d1/database",
  "after d1/database",
  "migrations",
  "2",
  "before storage/kv/namespaces",
  "after storage/kv/namespaces",
  "before r2/buckets",
  "after r2/buckets",
  "3",
  "before vectorize/v2/indexes",
  "after vectorize/v2/indexes",
  "4",
  "5",
  "assets",
  "before workers/scripts",
  "after workers/scripts",
  "6",
  "address",
  "7",
  "check",
  "socket",
  "binding",
  "dimensions",
  "callback",
  "saved worker",
  "before d1/database/" + uuid + "/query",
])("continues after %s without duplicates or key replacement", async (point, { onTestFinished }) => {
  const home = mkdtempSync(join(tmpdir(), "duckbot-install-"));
  onTestFinished(() => rmSync(home, { recursive: true }));
  const api = cloud(home);
  const stopped = await api.run(point);
  expect(stopped).toMatch(/\d\/7 .* failed.*data are safe.*deploy --resume/s);
  const previous = [...api.secrets];
  const output = await api.run("", "--resume");
  expect(output).toContain("works once");
  expect(api.secrets).toHaveLength(5);
  if (previous.length) expect(api.secrets).toEqual(previous);
  expect(api.writes).toEqual([
    "d1/database",
    "import",
    "storage/kv/namespaces",
    "r2/buckets",
    "r2/buckets",
    "vectorize/v2/indexes",
    "workers/scripts",
    "code",
  ]);
  expect(installations(home).list()[0].completedSteps).toContain("installed");
  expect(await api.run("", "--resume")).toContain("Already installed");
});

it("refuses another release and a Worker without the saved intent tag", async ({ onTestFinished }) => {
  const home = mkdtempSync(join(tmpdir(), "duckbot-install-"));
  onTestFinished(() => rmSync(home, { recursive: true }));
  const api = cloud(home);
  await api.run("after workers/scripts");
  const writes = [...api.writes];
  expect(await api.run("", "--resume", "y", { ...release, digest: "f".repeat(64) })).toContain(
    "original signed release",
  );
  api.tables["workers/scripts"]![0]!.tags = [];
  expect(await api.run("", "--resume")).toContain("Cannot verify");
  expect(api.writes).toEqual(writes);
});

it("stops on Ctrl-C, then shows one code and saves only its hash in D1", async ({ onTestFinished }) => {
  const home = mkdtempSync(join(tmpdir(), "duckbot-install-"));
  onTestFinished(() => rmSync(home, { recursive: true }));
  const api = cloud(home);
  expect(await api.run("interrupt")).toMatch(/Search index interrupted.*data are safe.*deploy --resume/s);
  expect(api.writes).not.toContain("vectorize/v2/indexes");
  const output = await api.run("", "--resume");
  const code = /Code +([\w-]{27}) /.exec(output)?.[1] ?? "";
  expect(code).toHaveLength(27);
  expect(output.split(code)).toHaveLength(2);
  expect(api.challenges).toEqual([createHash("sha256").update(code).digest("hex")]);
  expect(JSON.stringify(installations(home).list())).not.toContain(code);
});

it("requires --new to start another installation", async ({ onTestFinished }) => {
  const home = mkdtempSync(join(tmpdir(), "duckbot-install-"));
  onTestFinished(() => rmSync(home, { recursive: true }));
  const api = cloud(home);
  await api.run("after d1/database");
  const first = installations(home).list()[0];
  expect(await api.run()).toContain("--new");
  expect(installations(home).list()).toEqual([first]);
  await api.run("before d1/database", "--new");
  const records = installations(home).list();
  expect(records).toHaveLength(2);
  expect(records).toContainEqual(first);
});

it("recovers a tagged Worker even when it took the last available slot", async ({ onTestFinished }) => {
  const home = mkdtempSync(join(tmpdir(), "duckbot-install-"));
  onTestFinished(() => rmSync(home, { recursive: true }));
  const api = cloud(home);
  await api.run("after workers/scripts");
  for (let i = 0; i < 499; i++) api.tables["workers/scripts"]!.push({ id: "other-" + i });
  expect(await api.run("", "--resume")).toContain("works once");
  expect(api.secrets).toHaveLength(5);
});

it("rotates only the recorded server code after checking the account and binding", async ({ onTestFinished }) => {
  const home = mkdtempSync(join(tmpdir(), "duckbot-code-"));
  onTestFinished(() => rmSync(home, { recursive: true }));
  const api = cloud(home);
  await api.run();
  const records = installations(home).list();
  api.writes.length = 0;
  expect(await api.run("wrong account", "code")).toContain("Use account " + id);
  expect(await api.run("binding", "code")).not.toContain("Code ");
  expect(api.writes).toEqual([]);
  const output = await api.run("", "code");
  const code = /Code +([\w-]{27}) /.exec(output)?.[1] ?? "";
  expect(code).toHaveLength(27);
  expect(output).toContain(".example.workers.dev/setup");
  expect(api.writes).toEqual(["code"]);
  expect(api.challenges[1]).toBe(createHash("sha256").update(code).digest("hex"));
  expect(api.challenges[1]).not.toBe(api.challenges[0]);
  expect(installations(home).list()).toEqual(records);
});
