import { ApiError, type ApiClient, type PickedChatFile } from "@duckbot/data";
import { ChatFile } from "@duckbot/domain";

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

/** Whole percent of the bytes sent. `undefined`: the platform did not report bytes. */
export function uploadPercent({ sent, total }: Pick<ChatUpload, "sent" | "total">): number | undefined {
  return total > 0 ? Math.min(100, Math.floor((sent / total) * 100)) : undefined;
}

/** A request can fail before the application knows that the connection is gone. */
const LATE_SIGNAL_MS = 10_000;
const NOT_SENT = { sent: 0, total: 0 } as const;

type Api = Pick<ApiClient, "uploadChatFile" | "removeChatFile">;

/**
 * The draft files of one Composer. The state of each upload is only here. When the connection
 * returns, each waiting upload starts one time. A failed upload starts again only when the User asks.
 */
export class ChatUploads {
  private items: readonly ChatUpload[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly running = new Map<string, AbortController>();
  /** Failed because no answer came, with the time. The server did not refuse these files. */
  private readonly noAnswer = new Map<string, number>();
  /** The server got a request for these files, so it can have them also without an answer. */
  private readonly requested = new Set<string>();
  private connected = true;
  private closed = false;

  constructor(
    private readonly api: Api,
    private readonly bot: string,
    private readonly onDeleteFailed: () => void = () => {},
  ) {}

  readonly getItems = (): readonly ChatUpload[] => this.items;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  add(upload: NewChatUpload): void {
    if (this.closed) return;
    this.publish([...this.items, { ...upload, status: "waiting", ...NOT_SENT }]);
    if (this.connected) void this.start(upload.id);
  }

  /** The User selected a failed tile. */
  retry(id: string): void {
    if (this.find(id)?.status !== "failed") return;
    if (this.connected) void this.start(id);
    else this.patch(id, { status: "waiting", ...NOT_SENT });
  }

  /** An upload that runs goes on, and its file is deleted when it is stored. */
  remove(id: string): void {
    const item = this.find(id);
    if (!item) return;
    this.publish(this.items.filter((i) => i.id !== id));
    this.forget(item, this.onDeleteFailed);
  }

  /** The files for one message. `null`: not all files are ready, and nothing changes. */
  take(): ChatFile[] | null {
    const files = this.items.flatMap((i) => (i.file ? [i.file] : []));
    if (files.length !== this.items.length) return null;
    this.publish([]);
    return files;
  }

  setConnected(connected: boolean): void {
    if (connected === this.connected) return;
    this.connected = connected;
    if (!connected) {
      for (const { id, status } of this.items) {
        const failedAt = this.noAnswer.get(id);
        const late = failedAt !== undefined && Date.now() - failedAt < LATE_SIGNAL_MS;
        if (status !== "uploading" && !(status === "failed" && late)) continue;
        this.running.get(id)?.abort();
        this.running.delete(id);
        this.patch(id, { status: "waiting", ...NOT_SENT });
      }
      this.noAnswer.clear();
      return;
    }
    for (const item of this.items) if (item.status === "waiting") void this.start(item.id);
  }

  /** The Composer goes away. */
  clear(): void {
    const items = this.items;
    this.publish([]);
    for (const item of items) this.forget(item);
  }

  /** Sign-out: stop the uploads and forget the files. The session is gone, so no delete request. */
  close(): void {
    this.closed = true;
    for (const controller of this.running.values()) controller.abort();
    this.running.clear();
    this.publish([]);
  }

  private find(id: string) {
    return this.items.find((i) => i.id === id);
  }

  private publish(items: readonly ChatUpload[]): void {
    this.items = items;
    for (const listener of this.listeners) listener();
  }

  private patch(id: string, change: Partial<ChatUpload>): void {
    if (this.find(id)) this.publish(this.items.map((i) => (i.id === id ? { ...i, ...change } : i)));
  }

  /** An upload that runs deletes its own file at the end. */
  private forget({ id, file, status }: ChatUpload, onError?: () => void): void {
    if (file) this.discard(id, onError);
    else if (status !== "uploading" && this.requested.has(id)) this.discard(id);
  }

  private discard(id: string, onError: () => void = () => {}): void {
    this.api.removeChatFile(this.bot, id).catch(onError);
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
        this.bot,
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
