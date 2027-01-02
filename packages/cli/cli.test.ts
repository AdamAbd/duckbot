import { spawnSync } from "node:child_process";
import { expect, it } from "vite-plus/test";
import { run } from "./duckbot.cjs";
import { version } from "./package.json";

function cli(...args: string[]) {
  return spawnSync(process.execPath, ["duckbot.cjs", ...args], {
    cwd: import.meta.dirname,
    encoding: "utf8",
  });
}

it("shows help with only the available options", () => {
  const help = cli("--help");
  expect(help.status).toBe(0);
  expect(help.stdout).toContain("Usage: duckbot");
  expect(help.stdout).toContain("--version");
  expect(cli().stdout).toBe(help.stdout);
});

it("prints the package version", () => {
  expect(cli("--version").stdout.trim()).toBe(version);
});

it("rejects unavailable commands without printing input", () => {
  for (const name of ["remove", "pair", "unpair", "secret-value"]) {
    expect(cli("--help").stdout).not.toContain(name);
    const result = cli(name, "secret-value");
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toBe("Unknown command. Run duckbot --help.\n");
  }
});

const installer = new Map([["remove", (args: string[]) => ({ output: args.join(" ") })]]);
const bridge = new Set(["unpair"]);

it("groups shipped commands and runs the installer without a Bridge", () => {
  const help = run(["--help"], installer, bridge).output;
  expect(help).toContain("Installer commands:\n  remove\n\nBridge commands:\n  unpair");
  expect(run(["remove", "--keep"], installer, bridge)).toEqual({ output: "--keep" });
});

it("rejects shared and reversed names before dispatch", () => {
  expect(() => run([], installer, new Set(["remove"]))).toThrow();
  expect(() => run([], new Map(), new Set(["remove"]))).toThrow();
  expect(() => run([], new Map([["unpair", () => ({})]]))).toThrow();
  expect(() => run([], new Map([["other", () => ({})]]), new Set(["other"]))).toThrow();
});

it("distinguishes unsupported systems from a missing Bridge package", () => {
  expect(run(["unpair"], installer, bridge, "other")).toEqual({ error: "The Bridge does not support this system." });
  expect(run(["unpair"], installer, bridge, "linux-x64")).toEqual({ error: "The Bridge binary is not installed." });
});

it("refuses deploy without a pinned public key", () => {
  const result = cli("deploy");
  expect(result.status).toBe(1);
  expect(result.stderr).toBe("No release public key is pinned. Installation stopped.\n");
});

it("shows deploy in the installer group and hides unexpected arguments", () => {
  expect(cli("--help").stdout).toContain("Installer commands:\n  deploy");
  const result = cli("deploy", "secret-value");
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toBe("Usage: duckbot deploy\n");
});
