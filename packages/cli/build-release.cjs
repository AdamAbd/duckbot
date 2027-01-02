const { createPrivateKey, createPublicKey, sign } = require("node:crypto");
const { lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { checkRelease, digest, maxArchive } = require("./release.cjs");
const key = require("./release-key.cjs");

function buildRelease(version, entries, privateKey) {
  const sorted = [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const files = sorted.map(([path, bytes]) => ({ path, length: bytes.length, sha256: digest(bytes) }));
  const manifest = Buffer.from(JSON.stringify({ version, files }));
  const header = Buffer.alloc(4);
  header.writeUInt32BE(manifest.length);
  const signature = sign(null, manifest, privateKey);
  const archive = Buffer.concat([header, signature, manifest, ...sorted.map(([, bytes]) => bytes)]);
  return { archive, pin: { version, digest: digest(manifest) } };
}

function serverFiles() {
  const files = [];
  let remaining = maxArchive;
  function visit(source, path) {
    const stat = lstatSync(source);
    if (stat.isDirectory()) {
      for (const name of readdirSync(source)) visit(join(source, name), path + "/" + name);
      return;
    }
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > remaining) throw new Error("Invalid server file.");
    remaining -= stat.size;
    files.push([path, readFileSync(source)]);
  }
  visit(join(__dirname, "../../apps/web/.cloudflare/output/v1"), "apps/web/.cloudflare/output/v1");
  visit(join(__dirname, "../db/migrations/d1"), "packages/db/migrations/d1");
  return files;
}

if (require.main === module) {
  try {
    const publicKey = createPublicKey(key);
    const privateKey = createPrivateKey(process.env.DUCKBOT_RELEASE_KEY);
    const { archive, pin } = buildRelease(process.env.DUCKBOT_RELEASE_VERSION, serverFiles(), privateKey);
    if (checkRelease(archive, pin, publicKey).error) throw new Error("Invalid release.");
    const dir = join(__dirname, "dist");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "server.bin"), archive);
    writeFileSync(join(dir, "pin.json"), JSON.stringify(pin));
    process.stdout.write("Duck Bot " + pin.version + " SHA-256 " + pin.digest + "\n");
  } catch {
    process.stderr.write("Cannot sign the server release. Check the build, version and signing key.\n");
    process.exitCode = 1;
  }
}

module.exports = { buildRelease, serverFiles };
