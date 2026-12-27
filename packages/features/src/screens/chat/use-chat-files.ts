import {
  PickPermissionError,
  useApiClient,
  usePlatform,
  type ChatFileSource,
  type PickedChatFile,
} from "@duckbot/data";
import { ChatFile, MAX_CHAT_BYTES, MAX_CHAT_FILES, withChatFiles } from "@duckbot/domain";
import { toast, type ChatAttachmentData } from "@duckbot/ui";
import { onlineManager, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useUserText } from "../../app/config";
import { ChatUploads, uploadPercent, type ChatUpload } from "./chat-uploads";
import { chatFileQueryKey, createObjectUrl, fileMeta, revokeObjectUrl } from "./file-content";

interface SelectedFile {
  source: PickedChatFile;
  raw?: File;
}

const TYPES: Record<string, string> = {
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

const PERMISSION = {
  camera: "Camera access is off",
  photos: "Photo access is off",
  files: "File access is off",
} as const satisfies Record<ChatFileSource, string>;

/** UUID v4. React Native and pages without HTTPS have no `crypto.randomUUID`. */
function newFileId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replaceAll("x", () => Math.floor(Math.random() * 16).toString(16));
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

function withType(source: PickedChatFile): PickedChatFile {
  if (source.type && source.type !== "application/octet-stream") return source;
  const extension = source.name.split(".").pop()?.toLowerCase();
  return { ...source, type: (extension && TYPES[extension]) || "" };
}

/** Why this file cannot go to a Bot. */
function refusal({ name, size, type }: PickedChatFile): string | null {
  if (size > MAX_CHAT_BYTES) return `${name} is over 5 MB.`;
  if (size <= 0) return `${name} is empty.`;
  if (!ChatFile.shape.mime.safeParse(type).success) return `${name} isn't supported.`;
  if (ChatFile.shape.name.safeParse(name).success) return null;
  return `${name.length > 40 ? `${name.slice(0, 40)}…` : name} has a name that is too long or isn't allowed.`;
}

const STATE = { waiting: "waiting", uploading: "uploading", failed: "error", ready: "idle" } as const;

function tileOf(upload: ChatUpload): ChatAttachmentData {
  const { id, source, previewUrl, status } = upload;
  const progress = uploadPercent(upload);
  return {
    id,
    kind: source.type.startsWith("image/") ? "image" : "file",
    name: source.name,
    meta: fileMeta({ mime: source.type, size: source.size }),
    state: STATE[status],
    ...(previewUrl ? { src: previewUrl } : {}),
    ...(status === "uploading" && progress !== undefined ? { progress } : {}),
  };
}

/** The draft files of the Composer. `connected`: the chat has a connection. */
export function useChatFiles(bot: string, connected = true) {
  const api = useApiClient();
  const platform = usePlatform();
  const qc = useQueryClient();
  const userText = useUserText();
  const uploads = useMemo(
    () => new ChatUploads(api, bot, () => toast.error("Could not delete the uploaded file.")),
    [api, bot],
  );
  const items = useSyncExternalStore(uploads.subscribe, uploads.getItems, uploads.getItems);
  const online = useSyncExternalStore(
    (listener) => onlineManager.subscribe(listener),
    () => onlineManager.isOnline(),
    () => true,
  );
  useEffect(() => uploads.setConnected(online && connected), [uploads, online, connected]);
  useEffect(() => userText.onClose(() => uploads.close()), [uploads, userText]);
  useEffect(() => {
    // A picture URL lives as long as its tile.
    let urls = new Set<string>();
    const release = () => {
      const now = new Set(uploads.getItems().flatMap((i) => (i.previewUrl ? [i.previewUrl] : [])));
      for (const url of urls) if (!now.has(url)) revokeObjectUrl(url);
      urls = now;
    };
    const unsubscribe = uploads.subscribe(release);
    return () => {
      uploads.clear();
      unsubscribe();
    };
  }, [uploads]);

  function add(selected: SelectedFile[]) {
    const reasons: string[] = [];
    let extra = 0;
    for (const { source: picked, raw } of selected) {
      const source = withType(picked);
      const reason = refusal(source);
      if (reason) {
        reasons.push(reason);
        continue;
      }
      if (uploads.getItems().length >= MAX_CHAT_FILES) {
        extra += 1;
        continue;
      }
      const image = source.type.startsWith("image/");
      const previewUrl = image ? (raw ? createObjectUrl(raw) : source.previewUri) : undefined;
      uploads.add({ id: newFileId(), source, ...(raw ? { raw } : {}), ...(previewUrl ? { previewUrl } : {}) });
    }
    const refused = reasons.length + extra;
    if (refused === 0) return;
    if (extra > 0) reasons.push(`A message takes up to ${MAX_CHAT_FILES} files.`);
    toast.error(refused === 1 ? "1 file wasn't added" : `${refused} files weren't added`, {
      description: reasons.join(" "),
    });
  }

  const pick = platform.pickChatFiles;
  return {
    uploads: items,
    files: useMemo(() => items.map(tileOf), [items]),
    attach: (selected: File[]) => add(selected.map((raw) => ({ source: webFile(raw), raw }))),
    pick: pick
      ? (from: ChatFileSource) =>
          void pick(from)
            .then((picked) => add(picked.map((source) => ({ source }))))
            .catch((error: unknown) => {
              if (error instanceof PickPermissionError)
                toast.error(PERMISSION[error.source], {
                  description: "Allow it for Duck Bot in the settings of your phone. Your message is still here.",
                });
              else toast.error("Could not open the file picker.");
            })
      : undefined,
    retry: (id: string) => uploads.retry(id),
    remove: (id: string) => uploads.remove(id),
    /** The text with its files, or `null` while a file is not ready. */
    consume(text: string) {
      const before = uploads.getItems();
      const files = uploads.take();
      if (!files) return null;
      // The sent tile shows the picture at once, without a download.
      for (const { id, raw, source } of before)
        if (raw && source.type.startsWith("image/")) qc.setQueryData(chatFileQueryKey(bot, id), raw);
      return withChatFiles(text, files);
    },
  };
}
