import type { MarkdownExtension } from "@tanstack/markdown";
import { apps } from "../assets/apps.gen";

export const APP_TAG = "app-mention";
const longestFirst = [...apps].sort((a, b) => b[1].length - a[1].length);

/** Old messages and drafts contain only the display name. Keep the exact text and its offsets. */
export function appAt(source: string, index: number) {
  if (source[index] !== "@" || (index && !/[\s([{"'“‘]/u.test(source[index - 1]!))) return;
  for (const [toolkit, name, logo] of longestFirst) {
    if (!source.startsWith(name, index + 1)) continue;
    const end = index + 1 + name.length;
    if (/^(?:[\p{L}\p{N}_@/-]|\.[\p{L}\p{N}])/u.test(source.slice(end))) continue;
    return { toolkit, logo, text: source.slice(index, end) };
  }
}

export const appMentions: MarkdownExtension = {
  name: APP_TAG,
  inlineParser: {
    markers: "@",
    parse({ source, index, inLink }) {
      if (inLink) return;
      const app = appAt(source, index);
      if (!app) return;
      return {
        length: app.text.length,
        node: {
          type: "inlineComponent",
          name: APP_TAG,
          tagName: APP_TAG,
          attributes: {},
          properties: { toolkit: app.toolkit, text: app.text },
          children: [{ type: "text", value: app.text }],
        },
      };
    },
  },
};
