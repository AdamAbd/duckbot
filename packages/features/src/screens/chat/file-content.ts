import { ApiError, useApiClient, usePlatform } from "@duckbot/data";
import type { FilePreviewContent } from "@duckbot/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

/** The preview shows this many characters of a text file. */
const MAX_PREVIEW_CHARS = 200_000;

export const chatFileQueryKey = (bot: string, id: string) => ["chat-files", bot, id] as const;

/** For example `PDF · 1.8 MB`. */
export function fileMeta({ mime, size }: { mime: string; size: number }): string {
  const types: Record<string, string> = { "text/plain": "TXT", "text/markdown": "MD" };
  const type = types[mime] ?? mime.split("/")[1]?.toUpperCase() ?? "";
  const kb = Math.ceil(size / 1024);
  const amount = kb < 1024 ? `${kb} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`;
  return [type, amount].filter(Boolean).join(" · ");
}

export function createObjectUrl(blob: Blob): string | undefined {
  try {
    return URL.createObjectURL(blob);
  } catch {
    return undefined;
  }
}

export function revokeObjectUrl(url: string): void {
  if (url.startsWith("blob:")) URL.revokeObjectURL(url);
}

/** `FileReader` works on each Surface: the `Blob` of React Native has no `text()` and no `arrayBuffer()`. */
function read<T>(start: (reader: FileReader) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Cannot read this file."));
    reader.onload = () => resolve(reader.result as T);
    start(reader);
  });
}

/** A stored file. It loads one time, and only when `enabled`. */
export function useChatFileBlob(bot: string, id: string, enabled: boolean, local?: () => Promise<Blob>) {
  const api = useApiClient();
  return useQuery({
    queryKey: chatFileQueryKey(bot, id),
    queryFn: () => (local ? local() : api.chatFile(bot, id)),
    enabled,
    // The bytes of an id never change.
    staleTime: Infinity,
  });
}

/** URL for an image element. */
export function useBlobUrl(blob: Blob | undefined): string | undefined {
  const mobile = usePlatform().kind === "mobile";
  const [made, setMade] = useState<{ blob: Blob; url: string }>();
  useEffect(() => {
    if (!blob) return;
    let live = true;
    let url: string | undefined;
    if (mobile) {
      void read<string>((r) => r.readAsDataURL(blob)).then(
        (data) => live && setMade({ blob, url: data }),
        () => {},
      );
    } else {
      url = createObjectUrl(blob);
      if (url) setMade({ blob, url });
    }
    return () => {
      live = false;
      if (url) revokeObjectUrl(url);
    };
  }, [blob, mobile]);
  return made && made.blob === blob ? made.url : undefined;
}

export const isGone = (error: unknown) => error instanceof ApiError && error.status === 404;

/** What the preview shows. The file never runs: no HTML, no frame and no page of its own. */
export function useFilePreviewContent({
  blob,
  mime,
  error,
}: {
  blob: Blob | undefined;
  mime: string;
  error: unknown;
}): FilePreviewContent {
  const mobile = usePlatform().kind === "mobile";
  const image = mime.startsWith("image/");
  const url = useBlobUrl(image ? blob : undefined);
  const [made, setMade] = useState<{ blob: Blob; content: FilePreviewContent }>();
  useEffect(() => {
    if (!blob || image) return;
    let live = true;
    const show = (content: FilePreviewContent) => live && setMade({ blob, content });
    const content =
      mime !== "application/pdf"
        ? read<string>((r) => r.readAsText(blob)).then((text) => ({
            kind: "text" as const,
            text: text.slice(0, MAX_PREVIEW_CHARS),
            cut: text.length > MAX_PREVIEW_CHARS,
          }))
        : mobile
          ? Promise.resolve({ kind: "pdf" as const, data: new Uint8Array() })
          : read<ArrayBuffer>((r) => r.readAsArrayBuffer(blob)).then((data) => ({
              kind: "pdf" as const,
              data: new Uint8Array(data),
            }));
    content.then(show, () => show({ kind: "error", message: "This file can't be shown." }));
    return () => {
      live = false;
    };
  }, [blob, image, mime, mobile]);
  if (error)
    return {
      kind: "error",
      message: isGone(error) ? "This file isn't available anymore." : "Couldn't load this file.",
    };
  if (image) return url ? { kind: "image", src: url } : { kind: "loading" };
  return made && made.blob === blob ? made.content : { kind: "loading" };
}
