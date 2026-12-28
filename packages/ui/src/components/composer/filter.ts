import type { PickerItem } from "./picker.types";

/** Case-insensitive match on label, then description. At most 8 rows. */
export function filterPickerItems(items: readonly PickerItem[], query: string): PickerItem[] {
  const q = query.trim().toLowerCase();
  const hits = q
    ? items.filter((i) => i.label.toLowerCase().includes(q) || (i.description ?? "").toLowerCase().includes(q))
    : [...items];
  return hits.slice(0, 8);
}

/**
 * Markdown text of one picked mention. `@` keeps the display label (`@Research Bot`).
 * `/` sends the Skill slug (`/weekly-review`): the server invokes Skills only by slug.
 */
export function mentionMarkdown(attrs: { mentionSuggestionChar?: string; label?: string; id?: string } = {}): string {
  const trigger = attrs.mentionSuggestionChar ?? "@";
  const value = trigger === "/" ? (attrs.id ?? attrs.label) : (attrs.label ?? attrs.id);
  return `${trigger}${value ?? ""}`;
}

/** The files that the text can name. */
export function knownFiles(items: readonly PickerItem[]): ReadonlySet<string> {
  return new Set(items.flatMap((i) => (i.file ? [i.id] : [])));
}
