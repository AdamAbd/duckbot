/** The words of a Markdown text for a short preview. It keeps the line breaks. */
export function plainMarkdown(markdown: string): string {
  return markdown
    .replace(/```openui[\s\S]*?(?:```|$)/gi, " ")
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, "$1")
    .replace(/```/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*(?:[-*+]\s+|\d+\.\s+)/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/[*`]/g, "");
}
