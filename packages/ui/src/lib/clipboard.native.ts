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

export function canCopyPicture(): boolean {
  return true;
}

/** Copy a picture (Expo takes base64 without the type). Resolves `false` when the system refuses. */
export async function copyPicture(picture: Blob): Promise<boolean> {
  try {
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Cannot read this file."));
      reader.onload = () => resolve(reader.result as string);
      reader.readAsDataURL(picture);
    });
    await Clipboard.setImageAsync(url.slice(url.indexOf(",") + 1));
    return true;
  } catch {
    return false;
  }
}
