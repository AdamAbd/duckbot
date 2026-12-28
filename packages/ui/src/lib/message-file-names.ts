import type { InlineNode, MarkdownDocument, MarkdownExtension } from "@tanstack/markdown";
import type { MessageFileName } from "../components/chat/chat-message.types";

/** Element name of a File Name in the parsed text. */
export const FILE_NAME_TAG = "file-name";

// Private-use characters around the index of the name. Markdown reads them as plain letters.
const OPEN = "\uE000";
const CLOSE = "\uE001";
const MARK = /\uE000(\d+)\uE001/;

/**
 * Takes the File Names out of the text before the Markdown parser reads it, and puts them back as elements. So a
 * file name never becomes a link, HTML, or other Markdown.
 */
export function markFileNames(text: string, names: readonly MessageFileName[]) {
  const places = names.flatMap((file) => file.at.map((from) => ({ from, file })));
  places.sort((a, b) => a.from - b.from);
  const files: { id: string; name: string }[] = [];
  const clean = (part: string) => part.replace(/[\uE000\uE001]/g, "");
  let source = "";
  let end = 0;
  for (const { from, file } of places) {
    if (from < end || !text.startsWith(file.name, from)) continue;
    source += clean(text.slice(end, from)) + OPEN + files.length + CLOSE;
    files.push({ id: file.id, name: file.name });
    end = from + file.name.length;
  }
  source += clean(text.slice(end));

  const plain = (value: string) =>
    value.replace(new RegExp(MARK, "g"), (_, index: string) => files[Number(index)]?.name ?? "");
  /** Code and addresses have only plain text, so the name is text there. */
  const restore = (node: object): void => {
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === "string" && value.includes(OPEN)) Object.assign(node, { [key]: plain(value) });
      else if (value && typeof value === "object") restore(value as object);
    }
  };
  const extension: MarkdownExtension = {
    name: FILE_NAME_TAG,
    inlineParser: {
      markers: OPEN,
      parse: ({ source: all, index }) => {
        const found = MARK.exec(all.slice(index));
        const file = found?.index === 0 ? files[Number(found[1])] : undefined;
        if (!found || !file) return undefined;
        const node: InlineNode = {
          type: "inlineComponent",
          name: FILE_NAME_TAG,
          tagName: FILE_NAME_TAG,
          attributes: {},
          properties: { id: file.id, name: file.name },
          children: [{ type: "text", value: file.name }],
        };
        return { node, length: found[0].length };
      },
    },
    transformDocument: (document: MarkdownDocument) => restore(document),
  };
  return { source, extension };
}
