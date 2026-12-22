import { useApiClient, usePlatform, type PickedChatFile } from "@duckbot/data";
import { ChatFile, MAX_CHAT_FILES, MAX_CHAT_BYTES, withChatFiles } from "@duckbot/domain";
import { toast, type ChatAttachmentData } from "@duckbot/ui";
import { useEffect, useRef, useState } from "react";

interface DraftFile extends ChatAttachmentData {
  source: PickedChatFile;
  uploaded?: ChatFile;
}

interface SelectedFile {
  source: PickedChatFile;
  raw?: File;
}

function createPreviewUrl(file: File): string | undefined {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return undefined;
  try {
    return URL.createObjectURL(file);
  } catch {
    return undefined;
  }
}

function revokePreviewUrl(src: string | undefined) {
  if (!src || !src.startsWith("blob:")) return;
  if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
    URL.revokeObjectURL(src);
  }
}

function webFile(file: File): PickedChatFile {
  return {
    name: file.name,
    size: file.size,
    type: file.type,
    readBase64: async () => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return btoa(binary);
    },
  };
}

export function useChatFiles(bot: string) {
  const api = useApiClient();
  const platform = usePlatform();
  const next = useRef(0);
  const drafts = useRef(new Map<string, DraftFile>());
  const [files, setFiles] = useState<DraftFile[]>([]);
  const publish = () => setFiles([...drafts.current.values()]);
  const discard = (id: string) =>
    void api
      .call("removeChatFile", { params: { bot }, body: { id } })
      .catch(() => toast.error("Could not delete the uploaded file."));
  useEffect(() => {
    const entries = drafts.current;
    return () => {
      for (const f of entries.values()) {
        revokePreviewUrl(f.src);
        if (f.uploaded)
          void api.call("removeChatFile", { params: { bot }, body: { id: f.uploaded.id } }).catch(() => {});
      }
      entries.clear();
    };
  }, [api, bot]);
  async function upload(f: DraftFile) {
    const { source, id } = f;
    const current = { ...f, state: "uploading" as const, meta: "Uploading…" };
    drafts.current.set(id, current);
    publish();
    try {
      const uploaded = await api.call("uploadChatFile", {
        params: { bot },
        body: {
          name: source.name,
          mime: ChatFile.shape.mime.parse(source.type),
          size: source.size,
          data: await source.readBase64(),
        },
      });
      if (drafts.current.get(id) !== current) {
        discard(uploaded.id);
        return;
      }
      drafts.current.set(id, { ...f, uploaded, state: "idle", meta: Math.ceil(uploaded.size / 1024) + " KB" });
    } catch {
      if (drafts.current.get(id) !== current) return;
      drafts.current.set(id, { ...f, state: "error", meta: "Couldn't upload" });
    }
    publish();
  }
  function add(sources: SelectedFile[]) {
    for (const { source: selected, raw } of sources) {
      const source = { ...selected };
      if (!source.type || source.type === "application/octet-stream") {
        const extension = source.name.split(".").pop()?.toLowerCase();
        const types: Record<string, string> = {
          txt: "text/plain",
          md: "text/markdown",
          csv: "text/csv",
          json: "application/json",
          png: "image/png",
          jpg: "image/jpeg",
          jpeg: "image/jpeg",
          webp: "image/webp",
          pdf: "application/pdf",
        };
        source.type = (extension && types[extension]) || "";
      }
      if (drafts.current.size >= MAX_CHAT_FILES) {
        toast.error("Attach up to four files.");
        break;
      }
      if (source.size <= 0 || source.size > MAX_CHAT_BYTES) {
        toast.error("Choose a nonempty file up to 5 MB.");
        continue;
      }
      if (!ChatFile.shape.mime.safeParse(source.type).success || !ChatFile.shape.name.safeParse(source.name).success) {
        toast.error("Choose a text file, PDF, PNG, JPEG or WebP with a short name.");
        continue;
      }
      const isImage = source.type.startsWith("image/");
      const src = isImage ? (raw ? createPreviewUrl(raw) : source.previewUri) : undefined;
      void upload({
        id: String(++next.current),
        kind: isImage ? "image" : "file",
        name: source.name,
        ...(src ? { src } : {}),
        source,
      });
    }
  }
  const pick = platform.pickChatFiles;
  return {
    files,
    attach: (selected: File[]) => add(selected.map((raw) => ({ source: webFile(raw), raw }))),
    pick: pick
      ? () =>
          void pick()
            .then((picked) => add(picked.map((source) => ({ source }))))
            .catch(() => toast.error("Could not open the file picker."))
      : undefined,
    retry: (id: string) => {
      const f = drafts.current.get(id);
      if (f?.state === "error") void upload(f);
    },
    remove: (id: string) => {
      const f = drafts.current.get(id);
      drafts.current.delete(id);
      publish();
      revokePreviewUrl(f?.src);
      if (f?.uploaded) discard(f.uploaded.id);
    },
    consume(text: string) {
      const refs = [...drafts.current.values()].flatMap((f) => (f.uploaded ? [f.uploaded] : []));
      if (refs.length !== drafts.current.size) return null;
      for (const f of drafts.current.values()) revokePreviewUrl(f.src);
      drafts.current.clear();
      publish();
      return withChatFiles(text, refs);
    },
  };
}
