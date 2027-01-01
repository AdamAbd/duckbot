import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";

it("keeps the retired Worker address out of mobile code and documentation", () => {
  const root = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
  const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\0")
    .filter((file) => file && existsSync(join(root, file)));
  expect(files).toContain("AGENTS.md");
  expect(files).toContain("src/platform/config.ts");
  const retired = "duckbot-web.adam2802002.workers.dev";
  expect(files.filter((file) => readFileSync(join(root, file)).includes(retired))).toEqual([]);
});
