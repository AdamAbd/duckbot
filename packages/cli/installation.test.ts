import { expect, it } from "vite-plus/test";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
  unlinkSync,
  chmodSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installations } from "./installation.cjs";

const installationId = "duckbot-123456abcdef";
const accountId = "a".repeat(32);
const releaseDigest = "b".repeat(64);
const database = "12345678-1234-1234-1234-123456789abc";

it("saves only installation data and resumes from private files", ({ onTestFinished }) => {
  const home = mkdtempSync(join(tmpdir(), "duckbot-"));
  onTestFinished(() => rmSync(home, { recursive: true }));
  const store = installations(home);
  const input = { installationId, accountId, releaseDigest, token: "secret-token", vault: "secret-key" };
  const initial = store.create(input);
  store.complete(initial, "database", database);
  store.complete(store.load(installationId), "migrations", 7);
  const directory = join(home, ".duckbot-installations");
  const file = join(directory, installationId + ".json");
  expect(statSync(directory).mode & 0o777).toBe(0o700);
  expect(statSync(file).mode & 0o777).toBe(0o600);
  const bytes = readFileSync(file, "utf8");
  expect(bytes).not.toMatch(/secret-token|secret-key/);
  expect(JSON.parse(bytes)).toEqual({
    formatVersion: 1,
    installationId,
    accountId,
    releaseDigest,
    resourceIds: { database },
    migrationVersion: 7,
    completedSteps: ["database", "migrations"],
  });
  expect(installations(home).load(installationId)).toEqual(JSON.parse(bytes));
});

it("protects the previous step against stale, interrupted and unsafe writes", ({ onTestFinished }) => {
  const home = mkdtempSync(join(tmpdir(), "duckbot-"));
  onTestFinished(() => rmSync(home, { recursive: true }));
  const store = installations(home);
  const input = { installationId, accountId, releaseDigest };
  const first = store.create(input);
  const current = store.complete(first, "database", database);
  const file = join(home, ".duckbot-installations", installationId + ".json");
  expect(() => store.create(input)).toThrow();
  expect(() => store.complete(first, "migrations", 2)).toThrow();
  expect(() => store.complete(current, "token", "secret-token")).toThrow();
  expect(() => store.complete(current, "kv", "secret-token")).toThrow();
  writeFileSync(file + ".pending", "{");
  expect(() => store.complete(current, "migrations", 2)).toThrow();
  expect(store.load(installationId)).toEqual(current);
  unlinkSync(file + ".pending");
  chmodSync(file, 0o644);
  expect(() => store.load(installationId)).toThrow();
  unlinkSync(file);
  const other = store.create({ ...input, installationId: "duckbot-ffffffffffff" });
  symlinkSync(other.installationId + ".json", file);
  expect(() => store.load(installationId)).toThrow();
  expect(() => store.create(input)).toThrow();
  expect(store.load(other.installationId)).toEqual(other);
});

it("refuses unknown fields, mismatched names and linked directories", ({ onTestFinished }) => {
  const home = mkdtempSync(join(tmpdir(), "duckbot-"));
  onTestFinished(() => rmSync(home, { recursive: true }));
  const store = installations(home);
  const record = store.create({ installationId, accountId, releaseDigest });
  const directory = join(home, ".duckbot-installations");
  for (const extra of [
    { formatVersion: 2 },
    { installationId: "duckbot-ffffffffffff" },
    { token: "secret-token" },
    { resourceIds: { token: "secret-token" } },
  ]) {
    writeFileSync(join(directory, installationId + ".json"), JSON.stringify({ ...record, ...extra }));
    expect(() => store.list()).toThrow();
  }
  rmSync(directory, { recursive: true });
  symlinkSync(home, directory);
  expect(() => store.list()).toThrow();
  expect(() => store.create(record)).toThrow();
});
