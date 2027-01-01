import { updateLogos } from "./app-logos.ts";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { AppCategory, AppOrder, CatalogApp } from "@duckbot/domain";

/**
 * Makes the App catalog file from the Composio list, in the order of its usage (docs/architecture/harness.md
 * "Catalog source"). The owner runs it with their own key and examines the change before a release:
 *
 *   read -rs COMPOSIO_API_KEY && export COMPOSIO_API_KEY && vp run web#apps:update
 *
 * The key goes only to Composio. It never enters the file, a message, or the repository.
 */

/** One item of `GET /api/v3.1/toolkits`. Only the fields that the catalog uses. */
export interface ComposioToolkit {
  slug: string;
  name: string;
  /** `mcp`: Composio wraps an MCP server. Most of them are a second entry of the same App. */
  toolkit_type?: "api" | "mcp";
  /** The App has no sign-in, so there is nothing to connect. */
  no_auth?: boolean;
  meta: { description?: string; categories?: { id: string; name: string }[] };
}

type Fetch = (url: string, init: { headers: Record<string, string> }) => Promise<Response>;

const LIST_URL = "https://backend.composio.dev/api/v3.1/toolkits";
const FILE = fileURLToPath(new URL("../../../packages/domain/src/app-catalog.gen.ts", import.meta.url));
/** Enough for search, and short enough for a person to examine. */
const LIMIT = 250;
const MAX_TEXT = 120;
/** `START_APPS` of the domain package. A script that Node runs cannot import that package. */
const REQUIRED = ["notion", "gmail", "googledrive", "slack"];

/** Composio category names, in lower case. All other names have no category in Duck Bot. */
const CATEGORIES: Record<string, AppCategory> = {
  email: "email",
  "email newsletters": "email",
  "transactional email": "email",
  "scheduling & booking": "calendar",
  "event management": "calendar",
  "team chat": "messages",
  communication: "messages",
  "phone & sms": "messages",
  "video conferencing": "messages",
  "file management & storage": "files",
  documents: "files",
  notes: "files",
  "project management": "tasks",
  "task management": "tasks",
  productivity: "tasks",
  "developer tools": "developer",
  "server monitoring": "developer",
  "it operations": "developer",
  "app builder": "developer",
  "images & design": "design",
  "website builders": "design",
  databases: "data",
  spreadsheets: "data",
  analytics: "data",
  "business intelligence": "data",
};

/** Texts of Duck Bot. They say what a Bot can do, where Composio describes the company. */
const TEXTS: Record<string, string> = {
  notion: "Find pages, add notes and update databases",
  gmail: "Sum up threads and draft replies",
  googledrive: "Search and read your files",
  slack: "Read channels and send messages",
  linear: "Create issues and check a cycle",
  todoist: "Add tasks and plan your day",
  sentry: "Find errors and sum up issues",
  airtable: "Read and update your tables",
  hubspot: "Mail contacts and update deals",
  googlecalendar: "Read and change calendar events",
  github: "Read issues, pull requests and repositories",
  twitter: "Read and publish posts",
};

function shorten(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  const sentence = /^.*?[^.\s]{3,}\.(?=\s+[A-Z])/.exec(clean)?.[0] ?? clean;
  if (sentence.length <= MAX_TEXT) return sentence;
  return `${sentence.slice(0, MAX_TEXT - 1).replace(/[\s,;:]+\S*$/, "")}…`;
}

export async function listToolkits(key: string, fetchImpl: Fetch = fetch): Promise<ComposioToolkit[]> {
  const all: ComposioToolkit[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ sort_by: "usage", limit: "1000", ...(cursor ? { cursor } : {}) });
    const response = await fetchImpl(`${LIST_URL}?${query}`, { headers: { "x-api-key": key } });
    if (!response.ok) throw new Error(`Composio did not send the list (${response.status}).`);
    const page = (await response.json()) as { items: ComposioToolkit[]; next_cursor: string | null };
    all.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor);
  return all;
}

/** The first Apps that a User can connect, in the order of the list, and each App that has a text of Duck Bot. */
export function toCatalog(toolkits: readonly ComposioToolkit[], limit = LIMIT): CatalogApp[] {
  const apps = new Map<string, CatalogApp>();
  for (const { slug, name, toolkit_type, no_auth, meta } of toolkits) {
    const toolkit = slug.toLowerCase();
    if (no_auth || toolkit_type === "mcp" || apps.has(toolkit)) continue;
    if (apps.size >= limit && !TEXTS[toolkit]) continue;
    const known = (meta.categories ?? []).map((c) => CATEGORIES[c.name.toLowerCase()]);
    apps.set(toolkit, {
      toolkit,
      name,
      category: known.find((c) => c !== undefined) ?? null,
      description: TEXTS[toolkit] ?? shorten(meta.description || name),
    });
  }
  return [...apps.values()];
}

export function catalogFile(apps: readonly CatalogApp[], order: AppOrder, source: string): string {
  const row = (a: CatalogApp) =>
    `  { toolkit: ${JSON.stringify(a.toolkit)}, name: ${JSON.stringify(a.name)}, category: ${JSON.stringify(a.category)}, description: ${JSON.stringify(a.description)} },`;
  return [
    "// Made by apps/web/scripts/update-app-catalog.ts. Do not edit by hand.",
    `// Source: ${source}`,
    'import type { AppOrder, CatalogApp } from "./app-catalog";',
    "",
    `export const APP_ORDER: AppOrder = ${JSON.stringify(order)};`,
    "",
    "export const APPS: readonly CatalogApp[] = [",
    ...apps.map(row),
    "];",
    "",
  ].join("\n");
}

export async function updateAppCatalog(options: { key: string; path?: string; fetchImpl?: Fetch }): Promise<number> {
  const apps = toCatalog(await listToolkits(options.key, options.fetchImpl));
  const missing = REQUIRED.filter((toolkit) => !apps.some((a) => a.toolkit === toolkit));
  if (missing.length > 0) throw new Error(`The list has no ${missing.join(", ")}. The file did not change.`);
  const day = new Date().toISOString().slice(0, 10);
  if (!options.path) await updateLogos(apps, day);
  writeFileSync(options.path ?? FILE, catalogFile(apps, "usage", `${LIST_URL}?sort_by=usage, ${day}`));
  return apps.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const key = process.env["COMPOSIO_API_KEY"];
  if (!key) {
    console.error("Set COMPOSIO_API_KEY to your own Composio key.");
    process.exit(1);
  }
  const count = await updateAppCatalog({ key });
  console.log(`The catalog has ${count} Apps. Examine the change with \`git diff\` before a release.`);
}
