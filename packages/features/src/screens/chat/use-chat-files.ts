import {
  PickPermissionError,
  useApiClient,
  usePlatform,
  type ChatFilePlace,
  type ChatFileSource,
  type PickedChatFile,
} from "@duckbot/data";
import { ChatFile, MAX_CHAT_BYTES, MAX_CHAT_FILES, withFileNames } from "@duckbot/domain";
import { splitFileNames, toast, type ChatAttachmentData } from "@duckbot/ui";
import { onlineManager, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useUserText } from "../../app/config";
import {
  ChatUploads,
  totalPercent,
  uploadPercent,
  type ChatUpload,
  type MessageProject,
  type OutgoingMessage,
} from "./chat-uploads";
import { chatFileQueryKey, createObjectUrl, fileMeta, revokeObjectUrl } from "./file-content";
import { keepSending, keptUploads, stopKeeping } from "./send-later";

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

const shortName = (name: string) => (name.length > 40 ? `${name.slice(0, 40)}…` : name);

/** Why this file cannot go to a Bot. */
function refusal({ name, size, type }: PickedChatFile): string | null {
  if (size > MAX_CHAT_BYTES) return `${name} is over 5 MB.`;
  if (size <= 0) return `${name} is empty.`;
  if (!ChatFile.shape.mime.safeParse(type).success) return `${name} isn't supported.`;
  if (ChatFile.shape.name.safeParse(name).success) return null;
  return `${shortName(name)} has a name that is too long or isn't allowed.`;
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

export interface ChatFilesOptions {
  /** The chat has a connection. */
  connected?: boolean;
  /** Its socket is open. A message that waited goes out only then. */
  open?: boolean;
  /** Key of the draft text in `UserText`. */
  draftKey: string;
  /** Sends one message with its files. It gets each message one time. */
  onSend: (text: string, project?: MessageProject) => void;
  /** `onSend` also works after the User left the conversation. A chat with one Bot then uses its own socket. */
  sendsAfterLeave?: boolean;
}

/**
 * The draft files of the Composer, and Send. A message waits for its files. If the User leaves the
 * chat during the wait, the message still goes out (`send-later.ts`).
 */
export function useChatFiles(
  place: ChatFilePlace,
  { connected = true, open = true, draftKey, onSend, sendsAfterLeave = false }: ChatFilesOptions,
) {
  const api = useApiClient();
  const platform = usePlatform();
  const qc = useQueryClient();
  const userText = useUserText();
  const uploads = useMemo(
    () =>
      keptUploads(userText, draftKey) ??
      new ChatUploads(api, place, () => toast.error("Could not delete the uploaded file.")),
    [api, place, userText, draftKey],
  );
  const live = useRef(onSend);
  live.current = onSend;
  /** The Toasts with Undo, by file id. */
  const undos = useRef(new Map<string, string | number>());
  const bearer = platform.tokens !== null;
  const items = useSyncExternalStore(uploads.subscribe, uploads.getItems, uploads.getItems);
  const sending = useSyncExternalStore(uploads.subscribe, uploads.isHeld, uploads.isHeld);
  const clears = useSyncExternalStore(uploads.subscribe, uploads.getClears, uploads.getClears);
  const online = useSyncExternalStore(
    (listener) => onlineManager.subscribe(listener),
    () => onlineManager.isOnline(),
    () => true,
  );
  // Before the effect that takes over a message from `send-later.ts`.
  useEffect(() => uploads.setOpen(open), [uploads, open]);
  useEffect(() => {
    // A picture URL lives as long as its tile.
    let urls = new Set<string>();
    const release = () => {
      const now = new Set(uploads.allWithRemoved().flatMap((i) => (i.previewUrl ? [i.previewUrl] : [])));
      for (const url of urls) if (!now.has(url)) revokeObjectUrl(url);
      urls = now;
      // Undo is not possible anymore, for example because the message went out.
      for (const [id, shown] of undos.current) {
        if (uploads.canRestore(id)) continue;
        undos.current.delete(id);
        toast.dismiss(shown);
      }
    };
    release();
    const unsubscribe = uploads.subscribe(release);
    /** The held message as text for the Bot, one time. */
    const take = () => {
      const before = uploads.getItems();
      const message = uploads.release();
      if (!message) return null;
      // The sent tile shows the picture at once, without a download.
      for (const { id, raw, source } of before)
        if (raw && source.type.startsWith("image/")) qc.setQueryData(chatFileQueryKey(place, id), raw);
      return {
        text: withFileNames(splitFileNames(message.text), message.files),
        project: message.project,
        kept: message.kept,
      };
    };
    stopKeeping(userText, draftKey);
    uploads.onReady(() => {
      const message = take();
      // The User signed out in another tab during the wait, and its event is late.
      if (message?.kept && !userText.isOpen) return;
      if (message) live.current(message.text, message.project);
    });
    return () => {
      uploads.forgetRemoved();
      release();
      if (uploads.isHeld()) {
        const deliver = sendsAfterLeave ? live.current : undefined;
        keepSending({ uploads, userText, draftKey, api, bot: place, bearer, take, deliver, onEnd: unsubscribe });
        return;
      }
      uploads.clear();
      unsubscribe();
    };
  }, [uploads, userText, draftKey, api, place, bearer, qc, sendsAfterLeave]);
  useEffect(() => uploads.setConnected(online && connected), [uploads, online, connected]);
  useEffect(() => userText.onClose(() => uploads.close()), [uploads, userText]);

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

  /** `named`: the text has the name of the file, which goes away too. Then the User gets Undo. */
  function remove(id: string, named = false) {
    const name = uploads.getItems().find((i) => i.id === id)?.source.name;
    if (!named || name === undefined) return uploads.remove(id);
    uploads.removeForNow(id);
    // The message waited only for this file, and is out now.
    if (!uploads.canRestore(id)) return;
    const end = () => {
      if (undos.current.get(id) !== shown) return;
      undos.current.delete(id);
      uploads.forgetRemoved(id);
    };
    const shown = toast(`${shortName(name)} removed`, {
      action: {
        label: "Undo",
        onClick: () => {
          if (undos.current.get(id) !== shown) return;
          undos.current.delete(id);
          uploads.restore(id);
        },
      },
      onAutoClose: end,
      onDismiss: end,
    });
    undos.current.set(id, shown);
  }

  /** The text left its Composer, which knows the position of a removed name: Undo is not possible anymore. */
  const endUndo = useCallback(() => {
    const shown = [...undos.current.values()];
    undos.current.clear();
    uploads.forgetRemoved();
    for (const id of shown) toast.dismiss(id);
  }, [uploads]);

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
    remove,
    endUndo,
    /** A message waits for its files. */
    sending,
    /** Percent of all files together, for the wait. */
    progress: totalPercent(items),
    clears,
    send: (message: OutgoingMessage) => uploads.send(message),
    cancel: () => uploads.cancel(),
    /** The User changed the text of the draft. */
    touch: () => uploads.touch(),
  };
}
