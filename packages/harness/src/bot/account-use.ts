import { APP_APPROVAL_TOOL, APP_TOOL, toolkitOfSlug } from "@duckbot/domain";

/** What a saved Run and the instructions of a Routine say about one App (#235). */

/** The name of the App as a whole word, for example "Sum up my Gmail". */
export function namesApp(text: string, app: string): boolean {
  const name = app.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}])${name}(?![\\p{L}\\p{N}])`, "iu").test(text);
}

/** A call of a Composio tool of this App. */
export function isAppCall(toolName: string, input: unknown, app: string): boolean {
  if (toolName !== APP_TOOL && toolName !== APP_APPROVAL_TOOL) return false;
  const slug = (input as { slug?: unknown } | null)?.slug;
  return typeof slug === "string" && toolkitOfSlug(slug, [app]) === app;
}

/** The arguments of a call can be cut or empty when the Run stopped. */
export function jsonObject(text: string): Record<string, unknown> {
  try {
    const value = JSON.parse(text) as unknown;
    return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
