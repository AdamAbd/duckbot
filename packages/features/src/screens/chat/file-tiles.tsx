import { usePlatform, useChatFileBlob, type ChatFilePlace } from "@duckbot/data";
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
import { tellSaved } from "../../app/saved";
import { fileMeta, isGone, useBlobUrl, useFilePreviewContent } from "./file-content";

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

export function draftPreview({ id, source, raw, file }: ChatUpload): PreviewFile {
  const uri = source.previewUri;
  return {
    id,
    name: source.name,
    mime: source.type,
    size: source.size,
    width: file?.width,
    height: file?.height,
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
  // The User can still see a picture that the Bot could not read.
  const query = useChatFileBlob(place, file.id, image && shown);
  const url = useBlobUrl(image ? query.data : undefined);
  const lost = image && query.error !== null && !url;
  const now = isGone(query.error) ? "missing" : image && !url && !lost ? "loading" : (state ?? "idle");
  return (
    <AttachmentTile
      attachment={{
        id: file.id,
        name: file.name,
        kind: image ? "image" : "file",
        meta: fileMeta(file),
        state: now,
        ...(url ? { src: url } : {}),
        ...(lost ? { lost } : {}),
      }}
      onOpen={onOpen}
      {...(image ? { onShow: () => setShown(true) } : {})}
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

/** Saves or copies the data of a file, and tells the User when that did not work. */
export function useFileActions(file: Pick<PreviewFile, "name" | "mime">) {
  const { kind, saveFile } = usePlatform();
  const save = (saved: Blob) => {
    if (!saveFile) return download(saved, file.name);
    saveFile({ filename: file.name, mimeType: file.mime, content: saved }).then(
      (done) => done && tellSaved(kind),
      () => toast.error("Couldn't save the file. Try again."),
    );
  };
  const copy = (copied: Blob) =>
    void copyPicture(copied).then((ok) =>
      ok ? toast("Copied") : toast.error("Couldn't copy the picture.", { description: "Download it instead." }),
    );
  return { save, copy };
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
  const mobile = usePlatform().kind === "mobile";
  const picture = file.mime.startsWith("image/");
  // React Native has no canvas for PDF.js.
  const noPreview = mobile && file.mime === "application/pdf";
  const { data: blob, error, refetch } = useChatFileBlob(place, file.id, !noPreview, file.local);
  const shown = useFilePreviewContent({ blob, mime: file.mime, error });
  const content = noPreview ? { kind: "error" as const, message: "The phone app can't show a PDF yet." } : shown;
  const { save, copy } = useFileActions(file);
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
