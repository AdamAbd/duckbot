import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { COMMANDS } from "./commands";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

/** The SPA, build.rs (AppManifest), the capability, and the invoke handler list the same commands. */
const sorted = (list: ReadonlyArray<string | undefined>) => list.map(String).sort((a, b) => a.localeCompare(b));

describe("Tauri command allowlist", () => {
  const names = sorted(Object.values(COMMANDS));
  const buildRs = read("../../src-tauri/build.rs");
  const libRs = read("../../src-tauri/src/lib.rs");
  const capability = JSON.parse(read("../../src-tauri/capabilities/main.json")) as { permissions: string[] };

  it("build.rs lists exactly these commands", () => {
    const listed = [...(buildRs.split("const COMMANDS")[1] ?? "").matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
    expect(sorted(listed)).toEqual(names);
  });

  it("the capability allows exactly these commands plus events and window dragging", () => {
    const allowed = capability.permissions
      .filter((p) => p.startsWith("allow-"))
      .map((p) => p.slice(6).replaceAll("-", "_"));
    expect(sorted(allowed)).toEqual(names);
    expect(sorted(capability.permissions.filter((p) => !p.startsWith("allow-")))).toEqual([
      "core:event:allow-listen",
      "core:event:allow-unlisten",
      "core:window:allow-start-dragging",
    ]);
  });

  it("lib.rs registers exactly these commands", () => {
    const handler = libRs.split("generate_handler![")[1]?.split("]")[0] ?? "";
    const registered = [...handler.matchAll(/(?:commands|server)::([a-z_]+)/g)].map((m) => m[1]);
    expect(sorted(registered)).toEqual(names);
  });
});
