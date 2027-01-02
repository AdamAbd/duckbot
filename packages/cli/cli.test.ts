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
  for (const name of ["remove", "secret-value"]) {
    expect(cli("--help").stdout).not.toContain(name);
    const result = cli(name, "secret-value");
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toBe("Unknown command. Run duckbot --help.\n");
  }
});

const installer = new Map([["remove", (args: string[]) => ({ output: args.join(" ") })]]);
const bridge = new Set(["unpair"]);

it("groups shipped commands and runs the installer without a Bridge", async () => {
  const help = (await run(["--help"], installer, bridge)).output;
  expect(help).toContain("Installer commands:\n  remove\n\nBridge commands:\n  unpair");
  expect(await run(["remove", "--keep"], installer, bridge)).toEqual({ output: "--keep" });
});

it("rejects shared and reversed names before dispatch", async () => {
  await expect(run([], installer, new Set(["remove"]))).rejects.toThrow();
  await expect(run([], new Map(), new Set(["remove"]))).rejects.toThrow();
  await expect(run([], new Map([["unpair", () => ({})]]))).rejects.toThrow();
  await expect(run([], new Map([["other", () => ({})]]), new Set(["other"]))).rejects.toThrow();
});

it("distinguishes unsupported systems from a missing Bridge package", async () => {
  expect(await run(["unpair"], installer, bridge, "other")).toEqual({
    error: "The Bridge does not support this system.",
  });
  expect(await run(["unpair"], installer, bridge, "linux-x64")).toEqual({
    error: "The Bridge binary is not installed.",
  });
});

it("shows deploy in the installer group and hides unexpected arguments", () => {
  expect(cli("--help").stdout).toContain("Installer commands:\n  deploy");
  const result = cli("deploy", "secret-value");
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toBe("Usage: duckbot deploy\n");
});

it("offers Linux Pairing and rejects arguments before starting a privileged process", async () => {
  expect(cli("--help").stdout).toContain("Bridge commands:\n  pair\n  status\n  unpair");
  for (const name of ["pair", "status", "unpair"]) {
    expect(cli(name, "private-code").stderr).toBe("Usage: duckbot " + name + "\n");
    expect(await run([name], undefined, undefined, "linux-arm64")).toEqual({
      error: "The Bridge binary is not installed.",
    });
  }
});

it("requires a terminal to issue an owner code", () => {
  expect(cli("code").stderr).toContain("interactive terminal");
  expect(cli("code", "extra").stderr).toContain("Usage: duckbot code");
});

it("passes only complete folder commands to the Linux Bridge", async () => {
  expect(cli("--help").stdout).toContain("folders");
  for (const args of [["list"], ["add", "/srv/a b"], ["remove", "/srv/a b"]]) {
    expect(await run(["folders", ...args], undefined, undefined, "linux-arm64")).toEqual({
      error: "The Bridge binary is not installed.",
    });
  }
  for (const args of [[], ["approve"], ["add"], ["add", "relative"], ["list", "private"], ["remove", "/a", "/b"]]) {
    expect(cli("folders", ...args).stderr).toBe("Usage: duckbot folders list | add /path | remove /path\n");
  }
});
