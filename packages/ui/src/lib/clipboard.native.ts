import * as Clipboard from "expo-clipboard";

/** Copy text to the clipboard (Expo). Resolves `false` when the system refuses. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await Clipboard.setStringAsync(text);
    return true;
  } catch {
    return false;
  }
}

/** `expo-clipboard` keeps one form for each copy, so native copies the text without the rich form. */
export function copyRichText({ text }: { text: string; html?: string }): Promise<boolean> {
  return copyText(text);
}

/** Copy the Markdown as it is. `source` is only for the rich form of web. */
export function copyMarkdown(markdown: string, _source?: string): Promise<boolean> {
  return copyText(markdown);
}
