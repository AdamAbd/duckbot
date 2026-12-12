import { parseLabels } from "@duckbot/domain";

/** Split leading `key=value` tokens off a message: `status=open Check the price` → labels + text. */
export function splitLabels(text: string): { labels: Record<string, string>; markdown: string } {
  const [first = "", ...rest] = text.split("\n");
  const tokens = first.trim().split(/\s+/);
  let i = 0;
  while (i < tokens.length && /^[a-z0-9][a-z0-9-]{0,31}=\S{1,64}$/.test(tokens[i]!)) i++;
  if (i === 0) return { labels: {}, markdown: text };
  const labels = parseLabels(tokens.slice(0, i).join(" "));
  const markdown = [tokens.slice(i).join(" "), ...rest].join("\n").trim();
  return { labels, markdown };
}
