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

type Api = Pick<ApiClient, "uploadChatFile" | "removeChatFile">;

/**
 * The draft files of one Composer. The state of each upload is only here. When the connection
 * returns, each waiting upload starts one time. A failed upload starts again only when the User asks.
 */
export class ChatUploads {
  private items: readonly ChatUpload[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly running = new Map<string, AbortController>();
  /** Failed because no answer came, not because the server refused the file. */
  private readonly lostConnection = new Set<string>();
  private connected = true;
  /** How often the connection went away. */
  private losses = 0;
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
    this.publish([...this.items, { ...upload, status: "waiting", sent: 0, total: 0 }]);
    if (this.connected) void this.start(upload.id);
  }

  /** The User selected a failed tile. */
  retry(id: string): void {
    if (this.find(id)?.status !== "failed") return;
    if (this.connected) void this.start(id);
    else this.patch(id, { status: "waiting", sent: 0, total: 0 });
  }

  /** An upload that runs goes on, and its file is deleted when it is stored. */
  remove(id: string): void {
    const item = this.find(id);
    if (!item) return;
    this.publish(this.items.filter((i) => i.id !== id));
    if (item.file) this.discard(id, this.onDeleteFailed);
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
      this.losses += 1;
      for (const id of this.lostConnection) this.patch(id, { status: "waiting", sent: 0, total: 0 });
      this.lostConnection.clear();
      return;
    }
    for (const item of this.items) if (item.status === "waiting") void this.start(item.id);
  }

  /** The Composer goes away. */
  clear(): void {
    const items = this.items;
    this.publish([]);
    for (const item of items) if (item.file) this.discard(item.id);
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
    this.lostConnection.delete(id);
    this.patch(id, { status: "uploading", sent: 0, total: 0 });
    const losses = this.losses;
    let requested = false;
    try {
      const mime = ChatFile.shape.mime.parse(source.type);
      const data = await source.readBase64();
      // Removed, or signed out, while the device read the file.
      if (signal.aborted || !this.find(id)) return;
      requested = true;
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
        // The file can be stored although the answer did not come.
        if (noAnswer) this.discard(id);
      } else if (noAnswer && losses !== this.losses) {
        this.patch(id, { status: "waiting", sent: 0, total: 0 });
        // The connection can be back before the old request ends.
        this.running.delete(id);
        if (this.connected) void this.start(id);
      } else {
        if (noAnswer) this.lostConnection.add(id);
        this.patch(id, { status: "failed", sent: 0, total: 0 });
      }
    } finally {
      if (this.running.get(id) === controller) this.running.delete(id);
    }
  }
}
