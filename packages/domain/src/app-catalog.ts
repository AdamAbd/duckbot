import { z } from "zod";
import { APPS, APP_ORDER } from "./app-catalog.gen";

/** Categories of the App catalog. An App without one shows only in the full list and in search. */
export const AppCategory = z.enum(["email", "calendar", "messages", "files", "tasks", "developer", "design", "data"]);
export type AppCategory = z.infer<typeof AppCategory>;

/** One App of the catalog file (`app-catalog.gen.ts`). */
export interface CatalogApp {
  /** Composio toolkit slug, for example `gmail`. */
  toolkit: string;
  name: string;
  category: AppCategory | null;
  description: string;
}

/**
 * Order of the Apps in the file. `usage`: Composio sorted them by usage. `composio`: the order in which
 * Composio lists them, which it does not explain. Only `usage` permits the title `Most used`.
 */
export type AppOrder = "usage" | "composio";

/** The catalog of Duck Bot. The owner updates the file with `vp run web#apps:update`. */
export const APP_CATALOG: readonly CatalogApp[] = APPS;

/** `Start here` in the catalog, in this order. */
export const START_APPS: readonly string[] = ["notion", "gmail", "googledrive", "slack"];

const byToolkit = new Map(APPS.map((app, index) => [app.toolkit, { app, index }]));

/** The name in the catalog, or the slug of an App that is not in it. */
export function appName(toolkit: string): string {
  return byToolkit.get(toolkit)?.app.name ?? toolkit;
}

/** Position by usage, or `null` when the file has no usage order. */
export function appUsageRank(toolkit: string, order: AppOrder = APP_ORDER): number | null {
  return order === "usage" ? (byToolkit.get(toolkit)?.index ?? null) : null;
}
