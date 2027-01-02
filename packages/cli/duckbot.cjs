#!/usr/bin/env node
const { deploy } = require("./release.cjs");
const { spawnSync } = require("node:child_process");
const { version } = require("./package.json");

function startBridge(system, args) {
  if (args[0] === "folders") {
    const list = args[1] === "list" && args.length === 2;
    const change = ["add", "remove"].includes(args[1]) && args.length === 3 && args[2].startsWith("/");
    if (!list && !change) return { error: "Usage: duckbot folders list | add /path | remove /path" };
  } else if (args.length !== 1) return { error: "Usage: duckbot " + args[0] };
  if (system !== "linux-x64" && system !== "linux-arm64") return { error: "The Bridge does not support this system." };

  let binary;
  try {
    binary = require.resolve("@duckbot/bridge-" + system + "/bin/duckbot-bridge");
  } catch {
    return { error: "The Bridge binary is not installed." };
  }
  const root = process.getuid?.() === 0;
  const { status } = root
    ? spawnSync(binary, args, { stdio: "inherit" })
    : spawnSync("/usr/bin/sudo", ["--", binary, ...args], { stdio: "inherit" });
  if (!root && status === null) return { error: "The Bridge needs administrator rights and sudo." };
  return status === null ? { error: "The Bridge could not run." } : { status };
}

function code(args) {
  if (args.length) return { error: "Usage: duckbot code" };
  return require("./terminal.cjs").startCheck("Issue a new owner code", undefined, undefined, "code");
}

// Register only shipped commands. Installer handlers run in this process.
/**
 * @typedef {{ output?: string, error?: string, status?: number }} Result
 * @param {string[]} argv
 * @param {Map<string, (args: string[]) => Result | Promise<Result>>} installer
 * @param {Set<string>} bridge
 * @returns {Promise<Result>}
 */
async function run(
  argv,
  installer = new Map([
    ["deploy", deploy],
    ["code", code],
  ]),
  bridge = new Set(["pair", "status", "unpair", "folders"]),
  system = `${process.platform}-${process.arch}`,
) {
  if (installer.has("unpair") || bridge.has("remove") || [...bridge].some((name) => installer.has(name))) {
    throw new Error("Invalid command registration. Reserve remove for the installer and unpair for the Bridge.");
  }

  const [command, ...args] = argv;
  if (command === undefined || command === "--help" || command === "-h") {
    const lines = ["Usage: duckbot [command]", "  --help     Show help", "  --version  Show the version"];
    for (const [title, commands] of Object.entries({ Installer: installer, Bridge: bridge })) {
      if (commands.size) lines.push("", title + " commands:", ...Array.from(commands.keys(), (name) => "  " + name));
    }
    return { output: lines.join("\n") };
  }
  if (command === "--version" || command === "-v") return { output: version };
  if (installer.has(command)) return installer.get(command)(args);
  if (bridge.has(command)) return startBridge(system, argv);
  return { error: "Unknown command. Run duckbot --help." };
}

if (require.main === module) {
  run(process.argv.slice(2)).then(
    (result) => {
      if (result.error) process.stderr.write(result.error + "\n");
      if (result.output) process.stdout.write(result.output + "\n");
      process.exitCode = result.error ? 1 : (result.status ?? 0);
    },
    () => {
      process.stderr.write("The command could not finish.\n");
      process.exitCode = 1;
    },
  );
}

module.exports = { run };
