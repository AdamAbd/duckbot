import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";

/**
 * Web components use Base UI only (ADR 0014). This rule has no exceptions: build new components on Base UI.
 * Drawer (`vaul`) and Command (`cmdk`) install Radix UI packages themselves, but our code never imports them.
 */
const RADIX_PACKAGE = /["'](?:radix-ui|@radix-ui\/[^"'/]+)(?:\/[^"']*)?["']/;
/** `asChild` was the slot prop of Radix UI. Base UI uses `render`. */
const AS_CHILD = /\basChild\b/;

const root = fileURLToPath(new URL("..", import.meta.url));
/** Tracked and new files, but not ignored files. A deleted file stays in the list until the commit. */
const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "apps", "packages", "scripts"], {
  cwd: root,
  encoding: "utf8",
  maxBuffer: 32 * 1024 * 1024,
})
  .split("\n")
  .filter((file) => file && existsSync(join(root, file)));
const code = files.filter((file) => /\.[cm]?[jt]sx?$/.test(file) && file !== "scripts/radix-imports.test.ts");
const withMatch = (list: string[], pattern: RegExp) =>
  list.filter((file) => pattern.test(readFileSync(join(root, file), "utf8")));

it("finds the web components, the applications and the gallery", () => {
  for (const file of ["packages/ui/src/components/ui/dialog.web.tsx", "packages/ui/gallery/sections.tsx"])
    expect(code).toContain(file);
  expect(code.some((file) => file.startsWith("apps/web/src/"))).toBe(true);
});

it("never imports Radix UI", () => {
  expect(withMatch(code, RADIX_PACKAGE)).toEqual([]);
});

it("never uses asChild on web", () => {
  // The native components and the mobile application have their own `asChild` (React Native).
  const web = code.filter((file) => !file.startsWith("apps/mobile/") && !/(?:\.native\.|\/lib\/rn-)/.test(file));
  expect(withMatch(web, AS_CHILD)).toEqual([]);
});

it("never has Radix UI as a direct dependency", () => {
  const manifests = files.filter((file) => file.endsWith("package.json"));
  expect(manifests.length).toBeGreaterThan(1);
  expect(withMatch(["package.json", ...manifests], RADIX_PACKAGE)).toEqual([]);
});
