import { renderHtml } from "@tanstack/markdown/html";

/** Copy text to the clipboard (web, Tauri). Resolves `false` when the browser refuses. */
export async function copyText(text: string): Promise<boolean> {
  const clipboard = (globalThis as { navigator?: { clipboard?: { writeText(t: string): Promise<void> } } }).navigator
    ?.clipboard;
  if (!clipboard) return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Copy one text in two forms. An editor takes the rich text, and a plain field takes `text`. */
export async function copyRichText({ text, html }: { text: string; html?: string }): Promise<boolean> {
  if (html && typeof ClipboardItem !== "undefined") {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": new Blob([text], { type: "text/plain" }),
          "text/html": new Blob([html], { type: "text/html" }),
        }),
      ]);
      return true;
    } catch {
      // Some WebViews refuse rich text. Plain text can still work.
    }
  }
  return copyText(text);
}

/** Copy Markdown as it is, and as rich text. `source`: the Markdown of the rich text, if it is different. */
export function copyMarkdown(markdown: string, source = markdown): Promise<boolean> {
  return copyRichText({ text: markdown, html: renderHtml(source, { allowHtml: false }) });
}
