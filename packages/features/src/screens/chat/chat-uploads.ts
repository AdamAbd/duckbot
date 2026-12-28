import { ApiError, type ApiClient, type ChatFilePlace, type PickedChatFile } from "@duckbot/data";
import { ChatFile, MAX_CHAT_FILES, type Quote } from "@duckbot/domain";
import { splitFileNames } from "@duckbot/ui";

/** `waiting`: no connection. The upload starts by itself when the connection returns. */
export type ChatUploadStatus = "waiting" | "uploading" | "failed" | "ready";

/** One draft file of the Composer, and how far its upload is. */
export interface ChatUpload {
  /** Also the id of the stored file: a second try with the same id stores no second file. */
  readonly id: string;
  readonly source: PickedChatFile;
  /** Web and Desktop: the file itself. */
  readonly raw?: File;
  /** Local picture for the tile. */
  readonly previewUrl?: string;
  readonly status: ChatUploadStatus;
  /** Bytes of the request that left this device. `total` is 0 until the platform reports it. */
  readonly sent: number;
  readonly total: number;
  /** Only when `status` is `ready`. */
  readonly file?: ChatFile;
}

export type NewChatUpload = Pick<ChatUpload, "id" | "source" | "raw" | "previewUrl">;

/** The Project of a message for a Coding Agent. */
export interface MessageProject {
  desktopId: string;
  folder: string;
  readOnly: boolean;
}

/** A message that the User sent, before its files are ready. */
export interface OutgoingMessage {
  /** File Names are tokens (`fileNameToken`), so the removal of a file also removes its name. */
  text: string;
  project?: MessageProject;
  /** What the message replies to. */
  quote?: Quote | undefined;
  /** The Composer still shows the text, so it must become empty when the message goes out. */
  kept?: boolean;
}

/** A message with its files in the text (`withFileNames`). */
export type ReadyMessage = Pick<OutgoingMessage, "text" | "project" | "quote">;

/** Whole percent of the bytes sent. `undefined`: the platform did not report bytes. */
export function uploadPercent({ sent, total }: Pick<ChatUpload, "sent" | "total">): number | undefined {
  return total > 0 ? Math.min(100, Math.floor((sent / total) * 100)) : undefined;
}

/** Whole percent of all files together. `undefined`: the platform reported no bytes yet. */
export function totalPercent(items: readonly ChatUpload[]): number | undefined {
  if (!items.some((i) => i.status === "ready" || i.total > 0)) return undefined;
  const size = items.reduce((sum, i) => sum + i.source.size, 0);
  const sent = items.reduce(
    (sum, i) => sum + i.source.size * (i.status === "ready" ? 1 : i.total > 0 ? Math.min(1, i.sent / i.total) : 0),
    0,
  );
  return Math.floor((sent / size) * 100);
}

const hasWords = (text: string) => splitFileNames(text).some((part) => typeof part === "string" && part.trim());

/** A request can fail before the application knows that the connection is gone. */
const LATE_SIGNAL_MS = 10_000;
const NOT_SENT = { sent: 0, total: 0 } as const;

type Api = Pick<ApiClient, "uploadChatFile" | "removeChatFile">;

/**
 * The draft files of one Composer. The state of each upload is only here. When the connection
 * returns, each waiting upload starts one time. A failed upload starts again only when the User asks.
 *
 * It also holds the message that the User sent before the files were ready. `onReady` tells the owner
 * that the message can go out, and `release` gives it one time. A failed upload ends the hold.
 */
export class ChatUploads {
  private items: readonly ChatUpload[] = [];
  /** Files that the User can still get back with Undo. The server deletes them later. */
  private readonly removed = new Map<string, ChatUpload>();
  /** Each file that was here, in the order of the tiles. */
  private readonly order: string[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly running = new Map<string, AbortController>();
  /** Failed because no answer came, with the time. The server did not refuse these files. */
  private readonly noAnswer = new Map<string, number>();
  /** The server got a request for these files, so it can have them also without an answer. */
  private readonly requested = new Set<string>();
  private connected = true;
  /** The owner can send now. A message that waited must not wait again in the memory of a socket. */
  private open = true;
  private closed = false;
  private held: OutgoingMessage | null = null;
  /** A hold that ended because no answer came. It goes on if the connection proves to be gone. */
  private interrupted: OutgoingMessage | null = null;
  private clears = 0;
  private ready: () => void = () => {};

  constructor(
    private readonly api: Api,
    private readonly place: ChatFilePlace,
    private readonly onDeleteFailed: () => void = () => {},
  ) {}

  readonly getItems = (): readonly ChatUpload[] => this.items;

  readonly isHeld = (): boolean => this.held !== null;

  /** Changes each time a message goes out that the Composer still shows. */
  readonly getClears = (): number => this.clears;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** One owner at a time. It gets a call at once if a held message can go out now. */
  onReady(listener: () => void): void {
    this.ready = listener;
    this.check();
  }

  /** The User selected Send. The message goes out now, or when all files are ready. */
  send(message: OutgoingMessage): void {
    if (this.closed || this.held || this.items.some((i) => i.status === "failed")) return;
    this.interrupted = null;
    this.held = message;
    // With all files ready the connection does not matter: the socket keeps the message.
    if (this.allReady()) this.ready();
    else this.publish(this.items);
  }

  /** The User stops the send. The text and the files stay. */
  cancel(): void {
    if (!this.held) return;
    this.held = null;
    this.publish(this.items);
  }

  /** The held message with its files, one time. `null`: nothing to send. */
  release(): (OutgoingMessage & { files: ChatFile[] }) | null {
    const message = this.held;
    if (!message || !this.allReady()) return null;
    this.held = null;
    if (message.kept) this.clears += 1;
    this.forgetRemoved();
    const files = this.items.flatMap((i) => (i.file ? [i.file] : []));
    this.publish([]);
    return { ...message, files };
  }

  /** The User changed the draft, so a hold that ended must not go on. */
  touch(): void {
    this.interrupted = null;
  }

  add(upload: NewChatUpload): void {
    if (this.closed) return;
    this.touch();
    this.order.push(upload.id);
    this.publish([...this.items, { ...upload, status: "waiting", ...NOT_SENT }]);
    if (this.connected) void this.start(upload.id);
  }

  /** The User selected a failed tile. */
  retry(id: string): void {
    if (this.find(id)?.status !== "failed") return;
    this.touch();
    if (this.connected) void this.start(id);
    else this.patch(id, { status: "waiting", ...NOT_SENT });
  }

  /** An upload that runs goes on, and its file is deleted when it is stored. */
  remove(id: string): void {
    const item = this.find(id);
    if (!item) return;
    this.touch();
    this.publish(this.items.filter((i) => i.id !== id));
    this.forget(item, this.onDeleteFailed);
  }

  /** As `remove`, but the file stays until `restore` or `forgetRemoved`. Its upload goes on. */
  removeForNow(id: string): void {
    const item = this.items.find((i) => i.id === id);
    if (!item) return;
    this.touch();
    this.removed.set(id, item);
    this.publish(this.items.filter((i) => i.id !== id));
  }

  /** `restore` can still bring this file back. */
  readonly canRestore = (id: string): boolean => this.removed.has(id);

  /** Undo of `removeForNow`, one time. The file has the same id and the same place. */
  restore(id: string): void {
    const found = this.removed.get(id);
    if (!found) return;
    this.removed.delete(id);
    this.touch();
    this.publish([...this.items, found].sort((a, b) => this.order.indexOf(a.id) - this.order.indexOf(b.id)));
    if (this.connected && this.find(id)?.status === "waiting") void this.start(id);
  }

  /** The User cannot get this file back, or none of them without an `id`. */
  forgetRemoved(id?: string): void {
    for (const [key, item] of this.removed) {
      if (id !== undefined && key !== id) continue;
      this.removed.delete(key);
      this.forget(item);
    }
  }

  setOpen(open: boolean): void {
    this.open = open;
    this.check();
  }

  setConnected(connected: boolean): void {
    if (connected === this.connected) return;
    this.connected = connected;
    if (!connected) {
      for (const { id, status } of this.allWithRemoved()) {
        const failedAt = this.noAnswer.get(id);
        const late = failedAt !== undefined && Date.now() - failedAt < LATE_SIGNAL_MS;
        if (status !== "uploading" && !(status === "failed" && late)) continue;
        this.running.get(id)?.abort();
        this.running.delete(id);
        this.patch(id, { status: "waiting", ...NOT_SENT });
      }
      this.noAnswer.clear();
      const message = this.interrupted;
      this.interrupted = null;
      if (message && !this.held) this.send(message);
      return;
    }
    for (const item of this.allWithRemoved()) if (item.status === "waiting") void this.start(item.id);
    this.check();
  }

  /** The Composer goes away. */
  clear(): void {
    const items = this.items;
    this.held = null;
    this.forgetRemoved();
    this.touch();
    this.publish([]);
    for (const item of items) this.forget(item);
  }

  /** Sign-out: stop the uploads and forget the files. The session is gone, so no delete request. */
  close(): void {
    this.closed = true;
    this.held = null;
    this.touch();
    for (const controller of this.running.values()) controller.abort();
    this.running.clear();
    this.removed.clear();
    this.publish([]);
  }

  private find(id: string) {
    return this.items.find((i) => i.id === id) ?? this.removed.get(id);
  }

  /** Also the files that the User can get back. */
  allWithRemoved(): ChatUpload[] {
    return [...this.items, ...this.removed.values()];
  }

  private allReady(): boolean {
    return this.items.every((i) => i.status === "ready");
  }

  private check(): void {
    if (this.held && this.connected && this.open && this.allReady()) this.ready();
  }

  private publish(items: readonly ChatUpload[]): void {
    this.items = items;
    // There is no place for a removed file.
    if (items.length >= MAX_CHAT_FILES) this.forgetRemoved();
    const failed = items.filter((i) => i.status === "failed");
    if (this.held && failed.length > 0) {
      this.interrupted = failed.every((i) => this.noAnswer.has(i.id)) ? this.held : null;
      this.held = null;
    } else if (failed.some((i) => !this.noAnswer.has(i.id))) this.interrupted = null;
    // The User removed the last file of a message without text.
    if (items.length === 0 && !(this.held && hasWords(this.held.text))) this.held = null;
    for (const listener of this.listeners) listener();
    this.check();
  }

  private patch(id: string, change: Partial<ChatUpload>): void {
    const removed = this.removed.get(id);
    if (removed) this.removed.set(id, { ...removed, ...change });
    else if (this.find(id)) this.publish(this.items.map((i) => (i.id === id ? { ...i, ...change } : i)));
  }

  /** An upload that runs deletes its own file at the end. */
  private forget({ id, file, status }: ChatUpload, onError?: () => void): void {
    if (file) this.discard(id, onError);
    else if (status !== "uploading" && this.requested.has(id)) this.discard(id);
  }

  private discard(id: string, onError: () => void = () => {}): void {
    this.api.removeChatFile(this.place, id).catch(onError);
  }

  private async start(id: string): Promise<void> {
    const item = this.find(id);
    if (!item || this.running.has(id)) return;
    const { source } = item;
    const controller = new AbortController();
    const { signal } = controller;
    this.running.set(id, controller);
    this.noAnswer.delete(id);
    this.patch(id, { status: "uploading", ...NOT_SENT });
    let requested = false;
    try {
      const mime = ChatFile.shape.mime.parse(source.type);
      const data = await source.readBase64();
      // Removed, or signed out, while the device read the file.
      if (signal.aborted || !this.find(id)) return;
      requested = true;
      this.requested.add(id);
      const file = await this.api.uploadChatFile(
        this.place,
        { id, name: source.name, mime, size: source.size, data },
        {
          signal,
          onProgress: (sent, total) => {
            const now = this.find(id);
            if (now?.status === "uploading" && uploadPercent(now) !== uploadPercent({ sent, total }))
              this.patch(id, { sent, total });
          },
        },
      );
      if (signal.aborted) return;
      if (this.find(id)) this.patch(id, { status: "ready", file });
      else this.discard(id, this.onDeleteFailed);
    } catch (error) {
      if (signal.aborted) return;
      const noAnswer = requested && !(error instanceof ApiError);
      if (!this.find(id)) {
        if (noAnswer) this.discard(id);
      } else {
        if (noAnswer) this.noAnswer.set(id, Date.now());
        this.patch(id, { status: "failed", ...NOT_SENT });
      }
    } finally {
      if (this.running.get(id) === controller) this.running.delete(id);
    }
  }
}
