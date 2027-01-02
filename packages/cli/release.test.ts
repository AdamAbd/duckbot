import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vite-plus/test";
import { buildRelease } from "./build-release.cjs";
import { checkRelease } from "./release.cjs";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const files = [
  ["server/index.js", Buffer.from("throw new Error()")],
  ["client/app.css", Buffer.from("body{}")],
] as const;

it("checks a reproducible release before it reports success", () => {
  const release = buildRelease("1.4.0", files, privateKey);
  expect(buildRelease("1.4.0", [...files].reverse(), privateKey)).toEqual(release);
  expect(checkRelease(release.archive, release.pin, publicKey)).toEqual({
    files: new Map(files),
    digest: release.pin.digest,
    version: "1.4.0",
    output: "\n  Duck Bot 1.4.0 · signature is good",
  });
});

it("refuses a signed release when the CLI has no public key", async () => {
  const { archive, pin } = buildRelease("1.4.0", files, privateKey);
  const dir = mkdtempSync(join(tmpdir(), "duckbot-"));
  try {
    copyCli(dir, null, pin);
    writeFileSync(join(dir, "dist/server.bin"), archive);
    const { run } = createRequire(import.meta.url)(join(dir, "duckbot.cjs"));
    expect(await run(["deploy"])).toEqual({ error: "No release public key is pinned. Installation stopped." });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function copyCli(dir: string, key: string | null, pin: { version: string; digest: string }) {
  for (const name of [
    "package.json",
    "duckbot.cjs",
    "release.cjs",
    "terminal.cjs",
    "account.cjs",
    "installation.cjs",
  ]) {
    copyFileSync(join(import.meta.dirname, name), join(dir, name));
  }
  writeFileSync(join(dir, "release-key.cjs"), "module.exports = " + JSON.stringify(key));
  mkdirSync(join(dir, "dist"));
  writeFileSync(join(dir, "dist/pin.json"), JSON.stringify(pin));
}

it("refuses changed, extra, missing, unsigned and oversized data without a request", async () => {
  const { archive, pin } = buildRelease("1.4.0", files, privateKey);
  const changed = Buffer.from(archive);
  changed.writeUInt8(0, changed.length - 1);
  const dir = mkdtempSync(join(tmpdir(), "duckbot-"));
  const request = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected request"));
  try {
    copyCli(dir, publicKey.export({ type: "spki", format: "pem" }).toString(), pin);
    const { run } = createRequire(import.meta.url)(join(dir, "duckbot.cjs"));
    const path = join(dir, "dist/server.bin");
    writeFileSync(path, archive);
    vi.stubEnv("CI", "1");
    expect((await run(["deploy"])).error).toContain("interactive terminal");
    for (const input of [
      changed,
      Buffer.concat([archive, Buffer.from("extra")]),
      archive.subarray(0, -1),
      Buffer.concat([archive.subarray(0, 4), archive.subarray(68)]),
    ]) {
      writeFileSync(path, input);
      expect(await run(["deploy"])).toEqual({ error: "The release check failed. Installation stopped." });
    }
    truncateSync(path, 128 * 1024 * 1024 + 1);
    expect(await run(["deploy"])).toHaveProperty("error");
    expect(checkRelease(archive, pin, generateKeyPairSync("ed25519").publicKey)).toHaveProperty("error");
    expect(checkRelease(archive, { ...pin, version: "2.0.0" }, publicKey)).toHaveProperty("error");
    expect(checkRelease(archive, { ...pin, digest: "0".repeat(64) }, publicKey)).toHaveProperty("error");
    expect(request).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
    request.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  }
});

it("refuses even signed unsafe paths, duplicate paths and link records", () => {
  for (const path of ["../file", "/file", "C:/file", "dir\\file", "dir//file", "dir/./file", "server/index.js"]) {
    const { archive, pin } = buildRelease("1.4.0", [files[0], [path, Buffer.alloc(0)]], privateKey);
    expect(checkRelease(archive, pin, publicKey)).toHaveProperty("error");
  }
  const file = { path: "link", length: 0, sha256: createHash("sha256").digest("hex") };
  for (const text of [
    "{",
    JSON.stringify({ version: "1.4.0", files: [{ ...file, type: "symlink", target: "../file" }] }),
  ]) {
    const manifest = Buffer.from(text);
    const header = Buffer.alloc(4);
    header.writeUInt32BE(manifest.length);
    const archive = Buffer.concat([header, sign(null, manifest, privateKey), manifest]);
    const pin = { version: "1.4.0", digest: createHash("sha256").update(manifest).digest("hex") };
    expect(checkRelease(archive, pin, publicKey)).toHaveProperty("error");
  }
});
