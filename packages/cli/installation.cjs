const fs = require("node:fs");
const { homedir } = require("node:os");
const { join } = require("node:path");
const { isDeepStrictEqual } = require("node:util");

const classes = ["BotAgent", "UserHub", "DesktopRelay", "GroupDO", "ChannelDO"];
const keys = ["worker", "database", "kv", "bucket", "index", ...classes];
const hex = /^[a-f0-9]{32}$/;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const timestamp = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/;
const installation = /^duckbot-[a-f0-9]{12}$/;

function requireValid(ok) {
  if (!ok) throw new Error("Check the installation record.");
}

function validate(record, id) {
  const { formatVersion, installationId, accountId, resourceIds, releaseDigest, migrationVersion, completedSteps } =
    record;
  requireValid(
    isDeepStrictEqual(record, {
      formatVersion,
      installationId,
      accountId,
      resourceIds,
      releaseDigest,
      migrationVersion,
      completedSteps,
    }),
  );
  requireValid(formatVersion === 1 && installationId === id && typeof accountId === "string" && hex.test(accountId));
  requireValid(typeof releaseDigest === "string" && /^[a-f0-9]{64}$/.test(releaseDigest));
  requireValid(Number.isSafeInteger(migrationVersion) && migrationVersion >= 0);
  requireValid(Array.isArray(completedSteps) && new Set(completedSteps).size === completedSteps.length);
  requireValid(resourceIds && typeof resourceIds === "object" && !Array.isArray(resourceIds));
  for (const step of completedSteps) {
    if (step === "migrations") continue;
    requireValid(keys.includes(step));
    const value = resourceIds[step];
    const pattern = step === "database" ? uuid : step === "bucket" || step === "index" ? timestamp : hex;
    requireValid(typeof value === "string" && pattern.test(value));
  }
  requireValid(Object.keys(resourceIds).every((key) => keys.includes(key) && completedSteps.includes(key)));
  requireValid(!migrationVersion || completedSteps.includes("migrations"));
  return record;
}

function installations(home = homedir()) {
  const directory = join(home, ".duckbot-installations");
  function file(id) {
    requireValid(typeof id === "string" && installation.test(id));
    return join(directory, id + ".json");
  }
  function privateDirectory() {
    const stat = fs.lstatSync(directory, { throwIfNoEntry: false });
    if (!stat) return false;
    requireValid(stat.isDirectory() && stat.uid === process.getuid() && (stat.mode & 0o777) === 0o700);
    return true;
  }
  function load(id) {
    const path = file(id);
    requireValid(privateDirectory());
    const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
    const fd = fs.openSync(path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    try {
      const stat = fs.fstatSync(fd);
      requireValid(
        stat.isFile() &&
          stat.nlink === 1 &&
          stat.uid === process.getuid() &&
          (stat.mode & 0o777) === 0o600 &&
          stat.size <= 8192,
      );
      return validate(JSON.parse(fs.readFileSync(fd, "utf8")), id);
    } finally {
      fs.closeSync(fd);
    }
  }

  // The exclusive temporary file also serializes writers. Never remove another writer's lock.
  function save(record, previous) {
    const path = file(record.installationId);
    validate(record, record.installationId);
    if (!privateDirectory()) fs.mkdirSync(directory, { mode: 0o700 });
    const pending = path + ".pending";
    const fd = fs.openSync(pending, "wx", 0o600);
    try {
      if (previous) requireValid(isDeepStrictEqual(load(record.installationId), previous));
      else requireValid(!fs.lstatSync(path, { throwIfNoEntry: false }));
      fs.writeFileSync(fd, JSON.stringify(record));
      fs.fsyncSync(fd);
      fs.renameSync(pending, path);
      return record;
    } catch (error) {
      fs.unlinkSync(pending);
      throw error;
    } finally {
      fs.closeSync(fd);
    }
  }
  function create({ installationId, accountId, releaseDigest }) {
    return save({
      formatVersion: 1,
      installationId,
      accountId,
      releaseDigest,
      resourceIds: {},
      migrationVersion: 0,
      completedSteps: [],
    });
  }
  function complete(record, step, value) {
    const next = { ...record, completedSteps: [...record.completedSteps, step] };
    if (step === "migrations") next.migrationVersion = value;
    else next.resourceIds = { ...record.resourceIds, [step]: value };
    return save(next, record);
  }
  function list() {
    if (!privateDirectory()) return [];
    return fs
      .readdirSync(directory)
      .sort()
      .map((name) => {
        requireValid(name.endsWith(".json"));
        return load(name.slice(0, -5));
      });
  }
  return { load, create, complete, list };
}
function checkAccountId(record, target) {
  if (record && record.accountId !== target.id)
    return (
      "Selected account: " +
      target.label +
      "\n  Use account " +
      record.accountId +
      " for " +
      record.installationId +
      "."
    );
  return null;
}

// Bucket and index lists expose creation times instead of immutable IDs.
// A name alone never proves that the same resource still exists.
function checkResources(record, name, inventory) {
  const worker = name + "-web";
  const targets = [
    ["worker", worker, "id", "tag"],
    ["database", name, "name", "uuid"],
    ["kv", worker + "-kv", "title", "id"],
    ["bucket", worker + "-r2", "name", "creation_date"],
    ["index", name + "-memory", "name", "created_on"],
    ...classes.map((key) => [key, worker, "script", "id"]),
  ];
  for (const [key, expected, field, identity] of targets) {
    const namespace = classes.includes(key);
    const rows = inventory[namespace ? "namespaces" : key];
    const saved = record?.resourceIds[key];
    const mismatch = "Cannot verify " + expected + (namespace ? " " + key : "") + ". Check the installation record.";
    let found = false;
    for (const row of rows) {
      const actual = row[field];
      if (typeof actual !== "string" || !actual || (namespace && typeof row.class !== "string"))
        return "The resource check is incomplete. Check the Cloudflare resource list.";
      if (!record && /^duckbot(?:-|$)/i.test(actual)) {
        const label = actual.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "").slice(0, 100);
        return "Found " + label + " without a record. Restore the installation record from backup.";
      }
      if (actual !== expected || (namespace && row.class !== key)) continue;
      if (found || !saved || saved !== row[identity]) return mismatch;
      found = true;
    }
    if (saved && !found) return mismatch;
  }
  return null;
}

module.exports = { installations, classes, checkAccountId, checkResources };
