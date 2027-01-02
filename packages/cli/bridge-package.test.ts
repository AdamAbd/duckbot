import { expect, it } from "vite-plus/test";
import { manifests } from "./bridge-package.cjs";

it("pins both Linux packages to the CLI release and installs no scripts", () => {
  const { cli, binary } = manifests("1.2.3", "arm64");
  expect(cli.optionalDependencies).toEqual({
    "@duckbot/bridge-linux-arm64": "1.2.3",
    "@duckbot/bridge-linux-x64": "1.2.3",
  });
  expect(binary).toEqual({
    name: "@duckbot/bridge-linux-arm64",
    version: "1.2.3",
    os: ["linux"],
    cpu: ["arm64"],
    files: ["bin/duckbot-bridge"],
  });
  expect(manifests("1.2.3", "x64").binary.cpu).toEqual(["x64"]);
  expect(() => manifests("1.2.3", "mips")).toThrow();
});
