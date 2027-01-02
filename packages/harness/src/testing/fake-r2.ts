/** Test-only R2 bucket in memory, with the rules of R2 for an upload in parts. */
interface Stored {
  etag?: string;
  bytes: Uint8Array;
  options: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> };
}
const MIN_PART = 5 * 1024 * 1024;

export class FakeR2 {
  readonly objects = new Map<string, Stored>();
  readonly uploads = new Map<string, { key: string; options: Stored["options"]; parts: Map<number, Uint8Array> }>();
  /** The largest number of bytes in one call. */
  largest = 0;
  /** Each operation comes here first. It can throw. */
  before: (operation: string) => void | Promise<void> = () => undefined;
  private count = 0;

  private bytes(value: string | Uint8Array): Uint8Array {
    const bytes = typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value);
    this.largest = Math.max(this.largest, bytes.length);
    return bytes;
  }
  private object(key: string, { bytes, options }: Stored, range = { offset: 0, length: bytes.length }) {
    const body = bytes.slice(range.offset, range.offset + range.length);
    this.largest = Math.max(this.largest, body.length);
    return {
      key,
      size: bytes.length,
      ...options,
      body: new Blob([body]).stream(),
      arrayBuffer: async () => body.buffer,
    };
  }

  async put(key: string, value: string | Uint8Array, options: Stored["options"] & { onlyIf?: R2Conditional } = {}) {
    await this.before(`put ${key}`);
    const current = this.objects.get(key);
    if (options.onlyIf?.etagDoesNotMatch === "*" && current) return null;
    if (options.onlyIf?.etagMatches && current?.etag !== options.onlyIf.etagMatches) return null;
    const etag = crypto.randomUUID();
    this.objects.set(key, { bytes: this.bytes(value), options, etag });
    return { etag };
  }
  async get(key: string, { range }: { range?: { offset: number; length: number } } = {}) {
    await this.before(`get ${key}`);
    const stored = this.objects.get(key);
    return stored ? this.object(key, stored, range) : null;
  }
  async head(key: string) {
    await this.before(`head ${key}`);
    const stored = this.objects.get(key);
    return stored ? { key, etag: stored.etag, ...stored.options, size: stored.bytes.length } : null;
  }
  async delete(keys: string | string[]) {
    await this.before(`delete ${String(keys)}`);
    for (const key of [keys].flat()) this.objects.delete(key);
  }
  /** Two objects in one page without a limit, so a deletion must read more than one page. */
  async list({ prefix = "", limit = 2, startAfter = "" }: { prefix?: string; limit?: number; startAfter?: string }) {
    await this.before(`list ${prefix}`);
    const keys = [...this.objects.keys()].filter((k) => k.startsWith(prefix) && k > startAfter).sort();
    return {
      objects: keys.slice(0, limit).map((key) => ({ key, etag: this.objects.get(key)?.etag })),
      truncated: keys.length > limit,
    };
  }
  async createMultipartUpload(key: string, options: Stored["options"] = {}) {
    await this.before(`create ${key}`);
    this.count += 1;
    this.uploads.set(`upload_${this.count}`, { key, options, parts: new Map() });
    return this.resumeMultipartUpload(key, `upload_${this.count}`);
  }
  resumeMultipartUpload(key: string, uploadId: string) {
    const find = () => {
      const upload = this.uploads.get(uploadId);
      if (upload?.key !== key) throw new Error("The specified multipart upload does not exist");
      return upload;
    };
    return {
      uploadId,
      uploadPart: async (part: number, value: Uint8Array) => {
        await this.before(`part ${part}`);
        find().parts.set(part, this.bytes(value));
        return { partNumber: part, etag: `etag_${part}` };
      },
      complete: async (list: Array<{ partNumber: number; etag: string }>) => {
        await this.before("complete");
        const { parts, options } = find();
        const content = list.map(({ partNumber, etag }) => {
          const bytes = parts.get(partNumber);
          if (!bytes || etag !== `etag_${partNumber}`) throw new Error("A part is missing");
          return bytes;
        });
        const same = content.slice(0, -1).every((b) => b.length === content[0]!.length && b.length >= MIN_PART);
        if (!same || content.at(-1)!.length > content[0]!.length) throw new Error("The parts have wrong sizes");
        const bytes = new Uint8Array(content.reduce((sum, b) => sum + b.length, 0));
        let at = 0;
        for (const b of content) {
          bytes.set(b, at);
          at += b.length;
        }
        this.objects.set(key, { bytes, options });
        this.uploads.delete(uploadId);
        await this.before("completed");
      },
      abort: async () => {
        await this.before("abort");
        // No error for a complete upload, as in the local R2 of Cloudflare.
        this.uploads.delete(uploadId);
      },
    };
  }
}
