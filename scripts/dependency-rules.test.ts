import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";

/**
 * Dependency direction (docs/architecture/monorepo.md "Dependency Rules"): downward only.
 * Checked on both package.json dependencies and actual import specifiers.
 */
const ALLOWED: Record<string, string[]> = {
  "apps/web": ["features", "ui", "tokens", "data", "domain", "harness", "db"],
  "apps/desktop": ["features", "ui", "tokens", "data", "domain"],
  "apps/mobile": ["features", "ui", "tokens", "data", "domain"],
  "packages/features": ["ui", "tokens", "data", "domain"],
  "packages/ui": ["tokens"],
  "packages/tokens": [],
  "packages/data": ["domain"],
  "packages/domain": [],
  "packages/harness": ["domain", "db"],
  "packages/db": [],
};
/** Worker-only modules that platform-neutral code must never import. */
const WORKER_ONLY = /^(cloudflare:|agents$|agents\/|better-auth)/;
const WORKER_PACKAGES = new Set(["apps/web", "packages/harness", "packages/db"]);

const root = fileURLToPath(new URL("..", import.meta.url));
const IMPORT_RE = /(?:import|export)\s[^'"]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    if (name === "node_modules" || name.startsWith(".") || name === "dist") continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(ts|tsx|mts)$/.test(name)) out.push(full);
  }
  return out;
}

describe("dependency direction", () => {
  for (const [pkg, allowed] of Object.entries(ALLOWED)) {
    it(`${pkg} depends only on ${allowed.join(", ") || "nothing internal"}`, () => {
      const manifest = JSON.parse(readFileSync(join(root, pkg, "package.json"), "utf8")) as Record<
        string,
        Record<string, string> | undefined
      >;
      const declared = Object.keys({
        ...manifest.dependencies,
        ...manifest.devDependencies,
        ...manifest.peerDependencies,
      })
        .filter((d) => d.startsWith("@duckbot/"))
        .map((d) => d.slice("@duckbot/".length));
      expect(declared.filter((d) => !allowed.includes(d))).toEqual([]);

      const violations: string[] = [];
      for (const file of sourceFiles(join(root, pkg))) {
        const text = readFileSync(file, "utf8");
        for (const m of text.matchAll(IMPORT_RE)) {
          const spec = m[1] ?? m[2] ?? "";
          const internal = /^@duckbot\/([^/]+)/.exec(spec)?.[1];
          if (internal && !allowed.includes(internal)) violations.push(`${relative(root, file)} -> ${spec}`);
          if (!WORKER_PACKAGES.has(pkg) && WORKER_ONLY.test(spec))
            violations.push(`${relative(root, file)} -> ${spec}`);
        }
      }
      expect(violations).toEqual([]);
    });
  }
});

/** Keep the query keys of every Surface in the data package. Include tests and new source files. */
const inlineQueryKey =
  /\bqueryKey["']?\s*[:=]\s*\[|\bqueryKey\s*\[\s*0\s*\]|\b(?:getQueryData|setQueryData|getQueryState|setQueryDefaults|getQueryDefaults)\s*(?:<[^;()]*>)?\s*\(\s*\[/;

describe("shared query keys", () => {
  it.each([
    'useQuery({ queryKey: ["apps"] })',
    'qc.invalidateQueries({\n queryKey: ["apps"] })',
    'qc.setQueryData<Item[]>(["apps"], data)',
    'qc.getQueryData(["apps"])',
    "const queryKey = [...base, id]",
    'predicate: q => q.queryKey[0] === "apps"',
  ])("rejects %s", (source) => {
    expect(inlineQueryKey.test(source)).toBe(true);
  });

  it("uses shared keys in packages and apps", () => {
    const violations: string[] = [];
    for (const dir of ["packages", "apps/web", "apps/mobile", "apps/desktop"]) {
      for (const file of sourceFiles(join(root, dir))) {
        if (file === join(root, "packages/data/src/query-keys.ts")) continue;
        const source = readFileSync(file, "utf8");
        const match = inlineQueryKey.exec(source);
        if (match) violations.push(relative(root, file) + ":" + source.slice(0, match.index).split("\n").length);
      }
    }
    expect(violations).toEqual([]);
  });
});
