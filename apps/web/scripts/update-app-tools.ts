import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { knownAppToolClass } from "../../../packages/domain/src/app-tool-class.ts";
import type { AppToolGroup } from "@duckbot/domain";

/**
 * Makes the file that says what each catalog App can do, by Action Class (docs/architecture/harness.md
 * "Catalog source"). It reads the public Composio documentation, so it needs no key:
 *
 *   vp run web#apps:tools
 *
 * Run it after `apps:update`, because it has only the Apps of the catalog file.
 */

/** One App of `docs/public/data/toolkits.json`. Only the fields that the file uses. */
export interface PublicToolkit {
  slug: string;
  tools?: { slug: string; name: string }[];
}

const LIST_URL = "https://raw.githubusercontent.com/ComposioHQ/composio/next/docs/public/data/toolkits.json";
const path = (name: string) => fileURLToPath(new URL(`../../../packages/domain/src/${name}`, import.meta.url));
const ORDER: readonly AppToolGroup["actionClass"][] = [
  "read",
  "write",
  "send",
  "execute",
  "spend",
  "destructive",
  null,
];
const EXAMPLES = 3;
const MAX_NAME = 60;

/** The class comes from the slug only: the public list has no tags. */
export function toolGroups(tools: readonly { slug: string; name: string }[], toolkit?: string): AppToolGroup[] {
  return ORDER.flatMap((actionClass) => {
    const names = tools.filter((t) => knownAppToolClass(t.slug, [], toolkit) === actionClass).map((t) => t.name.trim());
    if (names.length === 0) return [];
    const examples = [...new Set(names)]
      .filter((n) => n && n.length <= MAX_NAME && !/deprecated/i.test(n))
      .slice(0, EXAMPLES);
    return [{ actionClass, count: names.length, examples }];
  });
}

export function toolsFile(apps: readonly string[], list: readonly PublicToolkit[], day: string, source: string) {
  const bySlug = new Map(list.map((t) => [t.slug.toLowerCase(), t.tools ?? []]));
  const rows = apps.flatMap((toolkit) => {
    const groups = toolGroups(bySlug.get(toolkit) ?? [], toolkit);
    if (groups.length === 0) return [];
    return `  ${JSON.stringify(toolkit)}: ${JSON.stringify(groups.map((g) => [g.actionClass, g.count, g.examples]))},`;
  });
  return [
    "// Made by apps/web/scripts/update-app-tools.ts. Do not edit by hand.",
    `// Source: ${source}`,
    'import type { AppToolRow } from "./app-tools";',
    "",
    `export const APP_TOOLS_DATE = ${JSON.stringify(day)};`,
    "",
    "export const APP_TOOLS: Readonly<Record<string, readonly AppToolRow[]>> = {",
    ...rows,
    "};",
    "",
  ].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // A saved copy of the list, or the public address.
  const [file, commit = "next"] = process.argv.slice(2);
  let text: string;
  if (file) text = readFileSync(file, "utf8");
  else {
    const response = await fetch(LIST_URL);
    if (!response.ok) throw new Error(`The list did not load (${response.status}). The file did not change.`);
    text = await response.text();
  }
  const apps = [...readFileSync(path("app-catalog.gen.ts"), "utf8").matchAll(/\{ toolkit: "([^"]+)"/g)].map(
    (m) => m[1]!,
  );
  const day = new Date().toISOString().slice(0, 10);
  const source = `docs/public/data/toolkits.json of github.com/ComposioHQ/composio (MIT) at ${commit}, ${day}.`;
  writeFileSync(path("app-tools.gen.ts"), toolsFile(apps, JSON.parse(text) as PublicToolkit[], day, source));
  console.log("Examine the change with `git diff` before a release.");
}
