import { usePlatform, type ChatFilePlace } from "@duckbot/data";
import type { ChatFile, ChatFileState } from "@duckbot/domain";
import {
  AttachmentTile,
  AttachmentTiles,
  FilePreview,
  canCopyPicture,
  copyPicture,
  toast,
  type PickerItem,
} from "@duckbot/ui";
import { useState } from "react";
import type { ChatUpload } from "./chat-uploads";
import { fileMeta, isGone, useBlobUrl, useChatFileBlob, useFilePreviewContent } from "./file-content";

/** The file in the preview. `local`: a draft file, which this device still has. */
export interface PreviewFile {
  id: string;
  name: string;
  mime: string;
  size: number;
  width?: number | undefined;
  height?: number | undefined;
  local?: () => Promise<Blob>;
}

export function draftPreview({ id, source, raw }: ChatUpload): PreviewFile {
  const uri = source.previewUri;
  return {
    id,
    name: source.name,
    mime: source.type,
    size: source.size,
    ...(raw ? { local: async () => raw } : uri ? { local: async () => (await fetch(uri)).blob() } : {}),
  };
}

/** The row of a file in the `@` list. */
export function filePickerItem({ id, name, mime, size }: Omit<PreviewFile, "local">): PickerItem {
  return {
    id,
    label: name,
    description: fileMeta({ mime, size }),
    group: "Files in this message",
    file: mime.startsWith("image/") ? "image" : "file",
  };
}

function SentTile({
  place,
  file,
  state,
  onOpen,
}: {
  place: ChatFilePlace;
  file: ChatFile;
  state?: ChatFileState;
  onOpen: () => void;
}) {
  const image = file.mime.startsWith("image/");
  const [shown, setShown] = useState(false);
  const load = image && state !== "missing";
  const query = useChatFileBlob(place, file.id, load && shown);
  const url = useBlobUrl(load ? query.data : undefined);
  const gone = isGone(query.error);
  const lost = load && query.error !== null && !url;
  return (
    <AttachmentTile
      attachment={{
        id: file.id,
        name: file.name,
        kind: image ? "image" : "file",
        meta: fileMeta(file),
        state: gone ? "missing" : (state ?? (load && !url && !query.error ? "loading" : "idle")),
        ...(url ? { src: url } : {}),
        ...(lost ? { lost } : {}),
      }}
      onOpen={onOpen}
      {...(load ? { onShow: () => setShown(true) } : {})}
    />
  );
}

/** The files of a sent message. */
export function SentFiles({
  place,
  files,
  states,
  onOpen,
}: {
  place: ChatFilePlace;
  files: readonly ChatFile[];
  states: Readonly<Record<string, ChatFileState>> | undefined;
  onOpen: (file: PreviewFile) => void;
}) {
  if (files.length === 0) return null;
  return (
    <AttachmentTiles align="end">
      {files.map((file) => {
        const state = states?.[file.id];
        return (
          <SentTile key={file.id} place={place} file={file} {...(state ? { state } : {})} onOpen={() => onOpen(file)} />
        );
      })}
    </AttachmentTiles>
  );
}

/** Web: save the file. The name in the link makes the browser save it and not open it. */
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The preview of one file. Mount it with the `id` as its key. */
export function ChatFilePreview({
  place,
  file,
  onClose,
}: {
  place: ChatFilePlace;
  file: PreviewFile;
  onClose: () => void;
}) {
  const { kind, saveFile } = usePlatform();
  const mobile = kind === "mobile";
  const picture = file.mime.startsWith("image/");
  // React Native has no canvas for PDF.js.
  const noPreview = mobile && file.mime === "application/pdf";
  const { data: blob, error, refetch } = useChatFileBlob(place, file.id, !noPreview, file.local);
  const shown = useFilePreviewContent({ blob, mime: file.mime, error });
  const content = noPreview ? { kind: "error" as const, message: "The phone app can't show a PDF yet." } : shown;
  const save = (saved: Blob) => {
    if (!saveFile) return download(saved, file.name);
    saveFile({ filename: file.name, mimeType: file.mime, content: saved }).then(
      (done) => done && toast(kind === "desktop" ? "Saved in Downloads" : "Saved"),
      () => toast.error("Couldn't save the file. Try again."),
    );
  };
  const copy = (copied: Blob) =>
    void copyPicture(copied).then((ok) =>
      ok ? toast("Copied") : toast.error("Couldn't copy the picture.", { description: "Download it instead." }),
    );
  return (
    <FilePreview
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      name={file.name}
      meta={fileMeta(file)}
      content={content}
      {...(picture ? { picture: { width: file.width, height: file.height } } : {})}
      {...(blob ? { onDownload: () => save(blob) } : {})}
      {...(blob && picture && canCopyPicture() ? { onCopy: () => copy(blob) } : {})}
      {...(error && !isGone(error) ? { onRetry: () => void refetch() } : {})}
    />
  );
}
