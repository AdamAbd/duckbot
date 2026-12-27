import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Manifest } from "./manifest";

/**
 * Compare the manifests of two output folders: `vp run web#screens:compare <before> <after>`.
 * Exit code 1 when a file is only in one folder. Different pictures are listed, not refused:
 * a ticket that changes the style expects them.
 */

const [before, after] = process.argv.slice(2);
if (!before || !after) {
  console.error("Usage: vp run web#screens:compare <before> <after>");
  process.exit(2);
}

function load(folder: string) {
  const manifest = JSON.parse(readFileSync(join(resolve(folder), "manifest.json"), "utf8")) as Manifest;
  return { commit: manifest.commit, files: new Map(manifest.groups.flatMap((g) => Object.entries(g.files))) };
}

const a = load(before);
const b = load(after);
const removed = [...a.files.keys()].filter((f) => !b.files.has(f));
const added = [...b.files.keys()].filter((f) => !a.files.has(f));
const changed = [...a.files].filter(([f, sha]) => b.files.has(f) && b.files.get(f) !== sha).map(([f]) => f);

console.log(`before ${a.commit}: ${a.files.size} files\nafter  ${b.commit}: ${b.files.size} files`);
for (const f of removed) console.log(`only before: ${f}`);
for (const f of added) console.log(`only after: ${f}`);
for (const f of changed) console.log(`different picture: ${f}`);
console.log(
  `${removed.length + added.length} missing, ${changed.length} different, same set: ${removed.length + added.length === 0}`,
);
process.exit(removed.length + added.length > 0 ? 1 : 0);
