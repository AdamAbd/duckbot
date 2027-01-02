// Stage the CLI and one native package on each Linux release host. No install hook.
const { chmodSync, cpSync, mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const pkg = require("./package.json");

function manifests(version, arch) {
  if (!/^\d+\.\d+\.\d+$/.test(version) || !["x64", "arm64"].includes(arch)) throw new Error("Invalid release");
  return {
    cli: {
      ...pkg,
      version,
      optionalDependencies: { "@duckbot/bridge-linux-x64": version, "@duckbot/bridge-linux-arm64": version },
    },
    binary: {
      name: "@duckbot/bridge-linux-" + arch,
      version,
      os: ["linux"],
      cpu: [arch],
      files: ["bin/duckbot-bridge"],
    },
  };
}

if (require.main === module) {
  if (process.platform !== "linux") throw new Error("Build on Linux");
  const [, , version, source, out] = process.argv;
  const { cli, binary } = manifests(version, process.arch);
  mkdirSync(out);
  mkdirSync(join(out, "binary/bin"), { recursive: true });
  const path = join(out, "binary/bin/duckbot-bridge");
  cpSync(source, path);
  chmodSync(path, 0o755);
  for (const file of pkg.files) cpSync(join(__dirname, file), join(out, "cli", file));
  for (const [name, manifest] of Object.entries({ cli, binary })) {
    writeFileSync(join(out, name, "package.json"), JSON.stringify(manifest, null, 2));
  }
}

module.exports = { manifests };
