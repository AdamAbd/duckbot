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

/** The WebView or browser can take a picture. It can still refuse one, so `copyPicture` also tells its result. */
export function canCopyPicture(): boolean {
  return (
    typeof ClipboardItem !== "undefined" &&
    typeof navigator.clipboard?.write === "function" &&
    // Older browsers have no `supports`, and take PNG.
    (ClipboardItem.supports?.("image/png") ?? true)
  );
}

/** A clipboard takes only PNG pictures. */
async function toPng(picture: Blob): Promise<Blob> {
  if (picture.type === "image/png") return picture;
  const bitmap = await createImageBitmap(picture);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    return await new Promise((resolve, reject) =>
      canvas.toBlob((png) => (png ? resolve(png) : reject(new Error("No picture"))), "image/png"),
    );
  } finally {
    bitmap.close();
  }
}

/** Copy a picture. Call it in the press of the User. Resolves `false` when the browser refuses. */
export async function copyPicture(picture: Blob): Promise<boolean> {
  if (!canCopyPicture()) return false;
  try {
    // The change to PNG goes in as a promise: WebKit permits no copy after a wait.
    await navigator.clipboard.write([new ClipboardItem({ "image/png": toPng(picture) })]);
    return true;
  } catch {
    return false;
  }
}
