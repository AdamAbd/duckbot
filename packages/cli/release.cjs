const { createHash, createPublicKey, verify } = require("node:crypto");
const { openSync, closeSync, fstatSync, readSync, constants } = require("node:fs");
const { join } = require("node:path");
const key = require("./release-key.cjs");

const maxArchive = 128 * 1024 * 1024;
const maxManifest = 1024 * 1024;
const refused = { error: "The release check failed. Installation stopped." };

function digest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

// Only regular files have a representation. No extraction or path resolution.
function checkRelease(archive, pin, publicKey) {
  try {
    if (archive.length > maxArchive || publicKey.asymmetricKeyType !== "ed25519") return refused;
    const size = archive.readUInt32BE(0);
    if (size > maxManifest || 68 + size > archive.length) return refused;
    const manifest = archive.subarray(68, 68 + size);
    if (digest(manifest) !== pin.digest || !verify(null, manifest, publicKey, archive.subarray(4, 68))) return refused;

    const { version, files } = JSON.parse(manifest.toString());
    if (version !== pin.version || !/^\d+\.\d+\.\d+$/.test(version) || typeof version !== "string") return refused;
    if (!Array.isArray(files) || !files.length || files.length > 10000) return refused;
    const canonical = [];
    const contents = new Map();
    let offset = 68 + size;
    let previous = "";
    for (const { path, length, sha256 } of files) {
      if (typeof path !== "string" || path <= previous || path.length > 512) return refused;
      if (path.split("/").some((part) => !/^[a-zA-Z0-9_@.-]+$/.test(part) || part === "." || part === ".."))
        return refused;
      if (!Number.isSafeInteger(length) || length < 0 || length > archive.length - offset) return refused;
      if (digest(archive.subarray(offset, offset + length)) !== sha256) return refused;
      contents.set(path, archive.subarray(offset, offset + length));
      canonical.push({ path, length, sha256 });
      previous = path;
      offset += length;
    }
    if (offset !== archive.length || !manifest.equals(Buffer.from(JSON.stringify({ version, files: canonical }))))
      return refused;
    return {
      files: contents,
      digest: pin.digest,
      version,
      output: "\n  Duck Bot " + version + " · signature is good",
    };
  } catch {
    return refused;
  }
}

function readBounded(name, limit) {
  const fd = openSync(join(__dirname, "dist", name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > limit) throw new Error("Invalid release file.");
    const bytes = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const count = readSync(fd, bytes, offset, bytes.length - offset);
      if (!count) throw new Error("Incomplete release file.");
      offset += count;
    }
    if (readSync(fd, Buffer.alloc(1))) throw new Error("Unexpected release data.");
    return bytes;
  } finally {
    closeSync(fd);
  }
}

function deploy(args) {
  if (args.length > 1 || (args.length && !["--resume", "--new"].includes(args[0])))
    return { error: "Usage: duckbot deploy" };
  if (!key) return { error: "No release public key is pinned. Installation stopped." };
  try {
    const pin = JSON.parse(readBounded("pin.json", 1024).toString());
    const result = checkRelease(readBounded("server.bin", maxArchive), pin, createPublicKey(key));
    if (result.error) return result;
    return require("./terminal.cjs").startCheck(result.output, undefined, result, args[0]);
  } catch {
    return refused;
  }
}

module.exports = { deploy, checkRelease, digest, maxArchive };
