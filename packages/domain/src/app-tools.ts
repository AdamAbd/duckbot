import { APP_TOOLS, APP_TOOLS_DATE } from "./app-tools.gen";
import type { AppToolGroup } from "./tools";

/**
 * Tools of each catalog App by Action Class. Only the server imports this file (`@duckbot/domain/app-tools`):
 * it is too large for a Surface. The owner updates the data with `vp run web#apps:tools`.
 */
export type AppToolRow = readonly [AppToolGroup["actionClass"], number, readonly string[]];

/** Day of the public Composio list. */
export const APP_TOOLS_CHECKED_ON: string = APP_TOOLS_DATE;

/** `null` when the file does not have the App. */
export function appTools(toolkit: string): AppToolGroup[] | null {
  const rows = Object.hasOwn(APP_TOOLS, toolkit) ? APP_TOOLS[toolkit] : undefined;
  return rows ? rows.map(([actionClass, count, examples]) => ({ actionClass, count, examples: [...examples] })) : null;
}
