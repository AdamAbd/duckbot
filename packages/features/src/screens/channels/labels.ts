import { parseLabels } from "@duckbot/domain";

/**
 * Split leading `key=value` tokens off a message: `status=open Check the price` → labels + text. `removed`:
 * how many characters went away before the text. The text itself does not change.
 */
export function splitLabels(text: string): { labels: Record<string, string>; markdown: string; removed: number } {
  const labels = /^\s*(?:[a-z0-9][a-z0-9-]{0,31}=\S{1,64}(?:[^\S\n]+|(?=\n)|$))+/.exec(text)?.[0];
  if (!labels) return { labels: {}, markdown: text, removed: 0 };
  const rest = text.slice(labels.length);
  const markdown = rest.trimStart();
  return { labels: parseLabels(labels), markdown: markdown.trimEnd(), removed: text.length - markdown.length };
}
