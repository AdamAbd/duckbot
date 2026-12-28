/** The words of a Markdown text for a short preview. It keeps the line breaks, the code, and each `*` that is not Markdown. */
export function plainMarkdown(markdown: string): string {
  const codes: string[] = [];
  // Code is not Markdown, so it waits outside the text for the other steps.
  const keep = (_match: string, code: string) => `\uE000${codes.push(code) - 1}\uE001`;
  return markdown
    .replace(/[\uE000\uE001]/g, "")
    .replace(/```openui[\s\S]*?(?:```|$)/gi, " ")
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, keep)
    .replace(/```/g, " ")
    .replace(/`([^`]+)`/g, keep)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*(?:[-*+]\s+|\d+\.\s+)/gm, "")
    .replace(/\*\*(?!\s)([^*]+)(?<!\s)\*\*/g, "$1")
    .replace(/(?<![\w*])\*(?![\s*])([^*\n]+)(?<!\s)\*(?![\w*])/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/\uE000(\d+)\uE001/g, (_match, i: string) => codes[Number(i)]!);
}
